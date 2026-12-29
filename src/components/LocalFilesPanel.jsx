/* eslint-disable react/prop-types */
import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FiExternalLink, FiFile, FiFolder, FiPlus, FiRefreshCw, FiSearch, FiUploadCloud } from "react-icons/fi";
import {
  chooseLocalTecaFolder,
  createFromTemplate,
  createLocalClientFolder,
  findLocalPatientFolder,
  listLocalTemplates,
  uploadLocalFile,
  localErrorMessage,
  LocalHelperUnavailableError,
  openLocalFile,
} from "@/utils/localHelper";
import { useLocalHelper } from "@/utils/useLocalHelper";
import { isMobileDevice } from "@/utils/device";

const MAX_UPLOAD_BYTES = 500 * 1024 * 1024;

const OPEN_ERRORS = {
  ARCHIVO_NO_ENCONTRADO: "El archivo ya no está en la carpeta. Actualiza la lista.",
  TIPO_NO_PERMITIDO: "Por seguridad, TECA no abre programas, scripts ni accesos directos.",
};

function notFoundReason(error, data, originRejected) {
  if (originRejected) {
    return `El auxiliar de TECA de este equipo no admite esta dirección (${window.location.origin}). Instala la versión nueva desde Clientes → Carpeta de TECA.`;
  }
  if (error instanceof LocalHelperUnavailableError) {
    return "El auxiliar de TECA no está instalado o no está activo en este equipo. Se instala desde Clientes → Carpeta de TECA.";
  }
  if (error) return "No se ha podido consultar la carpeta de TECA.";
  const estructura = data?.estructura;
  if (!estructura) return "El auxiliar de TECA de este equipo está desactualizado. Instala la versión nueva.";
  if (!estructura.elegida) {
    return "Todavía no se ha elegido la carpeta principal de TECA en este equipo (se elige en Clientes).";
  }
  if (!estructura.existe) return `No se encuentra la carpeta ${estructura.carpetaTeca}.`;
  if (!estructura.completa) {
    return `En ${estructura.carpetaTeca} falta: ${estructura.faltan.join(", ")}.`;
  }
  return `No hay ninguna carpeta para este cliente en ${data.carpetaAdjuntos}.`;
}

// Documentos del cliente en <carpeta principal>\Datos adjuntos\<cliente>, abiertos con
// el Word/Excel del ordenador a través del auxiliar local.
const LocalFilesPanel = ({ customer }) => {
  const [status, setStatus] = useState({ text: "", error: false });
  const { originRejected } = useLocalHelper();
  const folderNames = [customer.legacyFolderName, customer.fullName];
  const folder = useQuery({
    queryKey: ["local-folder", customer.id, ...folderNames],
    queryFn: () => findLocalPatientFolder(folderNames),
    retry: false,
    // Al volver de Word/Excel se refresca la lista (fechas de modificación).
    refetchOnWindowFocus: true,
  });

  const openMutation = useMutation({
    mutationFn: (fileName) => openLocalFile(folder.data.carpeta, fileName),
    onMutate: (fileName) => setStatus({ text: `Abriendo ${fileName}…`, error: false }),
    onSuccess: (_, fileName) =>
      setStatus({ text: `${fileName} se ha abierto en este ordenador.`, error: false }),
    onError: (error) =>
      setStatus({
        text:
          error instanceof LocalHelperUnavailableError
            ? "No se ha podido contactar con el auxiliar de TECA."
            : OPEN_ERRORS[error.code] || "No se ha podido abrir el archivo.",
        error: true,
      }),
  });

  const queryClient = useQueryClient();
  const chooseMutation = useMutation({
    mutationFn: chooseLocalTecaFolder,
    onMutate: () =>
      setStatus({
        text: "Elige la carpeta principal de TECA en la ventana que se ha abierto en este ordenador…",
        error: false,
      }),
    onSuccess: async (result) => {
      if (result.cancelado) {
        setStatus({ text: "", error: false });
        return;
      }
      setStatus({ text: `Carpeta principal de TECA: ${result.carpetaTeca}`, error: false });
      // La carpeta afecta a todos los clientes, al estado del auxiliar y a las plantillas.
      await Promise.all(
        ["local-folder", "local-helper-status", "local-templates", "local-client"].map((key) =>
          queryClient.invalidateQueries({ queryKey: [key] })
        )
      );
    },
    onError: (error) =>
      setStatus({
        text:
          error instanceof LocalHelperUnavailableError
            ? "No se ha podido contactar con el auxiliar de TECA."
            : error.code === "DIALOGO_YA_ABIERTO"
              ? "Ya hay una ventana de elegir carpeta abierta en este ordenador."
              : error.code === "ESTRUCTURA_NO_VALIDA"
                ? `Esa no es la carpeta principal de TECA (le falta: ${error.data.faltan.join(", ")}). Elige la carpeta que contiene Pacientes, Fichas Paciente y Datos adjuntos.`
                : "No se ha podido cambiar la carpeta de TECA.",
        error: true,
      }),
  });

  // Nombre de la carpeta del cliente en Datos adjuntos (la real si ya existe).
  const clientFolderName = folder.data?.carpeta || customer.legacyFolderName || customer.fullName;

  // Crear (o completar) la carpeta del cliente con las plantillas de Fichas Paciente.
  const templatesMutation = useMutation({
    mutationFn: () => createLocalClientFolder(clientFolderName),
    onMutate: () => setStatus({ text: "Creando los archivos del cliente…", error: false }),
    onSuccess: async (result) => {
      setStatus({
        text: result.creada
          ? `Carpeta creada con ${result.copiados.length} plantilla(s).`
          : result.copiados.length
            ? `Añadidas ${result.copiados.length} plantilla(s).`
            : "La carpeta ya tenía todas las plantillas.",
        error: false,
      });
      await queryClient.invalidateQueries({ queryKey: ["local-folder", customer.id] });
    },
    onError: (error) => setStatus({ text: localErrorMessage(error, "No se han podido crear los archivos."), error: true }),
  });

  const found = folder.data?.encontrada;
  const folderReady = Boolean(folder.data?.estructura?.completa);
  const inExcel = customer.legacySourceRow !== null && customer.legacySourceRow !== undefined;
  const canAddFiles = folderReady && (found || inExcel);
  const fileInput = useRef(null);

  const templates = useQuery({
    queryKey: ["local-templates"],
    queryFn: listLocalTemplates,
    enabled: canAddFiles,
    retry: false,
    staleTime: 60_000,
  });
  const refreshFolder = () => queryClient.invalidateQueries({ queryKey: ["local-folder", customer.id] });

  // Se suben de uno en uno; si alguno falla, se sigue con los demás y se dice cuál.
  const uploadMutation = useMutation({
    mutationFn: async (files) => {
      const saved = [];
      const failed = [];
      for (const [index, file] of files.entries()) {
        setStatus({ text: `Subiendo ${file.name} (${index + 1} de ${files.length})…`, error: false });
        if (file.size > MAX_UPLOAD_BYTES) {
          failed.push(`${file.name}: ${localErrorMessage({ code: "ARCHIVO_DEMASIADO_GRANDE" })}`);
          continue;
        }
        try {
          saved.push((await uploadLocalFile(clientFolderName, file)).nombre);
        } catch (error) {
          failed.push(`${file.name}: ${localErrorMessage(error, "no se ha podido subir")}`);
        }
      }
      return { saved, failed };
    },
    onSettled: async (result, error) => {
      const parts = [];
      if (result?.saved.length) parts.push(`Guardado en la carpeta del cliente: ${result.saved.join(", ")}.`);
      if (result?.failed.length) parts.push(`No subido: ${result.failed.join(" · ")}`);
      if (error) parts.push(localErrorMessage(error, "No se ha podido subir el archivo."));
      setStatus({ text: parts.join(" "), error: Boolean(error || result?.failed.length) });
      await refreshFolder();
    },
  });

  const newDocMutation = useMutation({
    mutationFn: (template) => createFromTemplate(clientFolderName, template),
    onMutate: (template) => setStatus({ text: `Creando ${template}…`, error: false }),
    onSuccess: async (result) => {
      setStatus({ text: `${result.nombre} creado y abierto en este ordenador.`, error: false });
      await refreshFolder();
    },
    onError: (error) => setStatus({ text: localErrorMessage(error, "No se ha podido crear el documento."), error: true }),
  });
  const templatesButton = (label) => (
    <button className="button-primary" disabled={templatesMutation.isPending} onClick={() => templatesMutation.mutate()}>
      <FiPlus /> {templatesMutation.isPending ? "Creando…" : label}
    </button>
  );
  // El selector solo tiene sentido si el auxiliar responde en este equipo.
  const helperActive = Boolean(folder.data);
  const chooseButton = (
    <button
      className={found ? "button-secondary" : "button-primary"}
      disabled={chooseMutation.isPending}
      onClick={() => chooseMutation.mutate()}
    >
      <FiSearch /> {chooseMutation.isPending ? "Eligiendo…" : "Elegir carpeta de TECA"}
    </button>
  );

  return (
    <section className="card" style={{ marginBottom: 18 }}>
      <div
        className="card-pad"
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 12,
          flexWrap: "wrap",
          borderBottom: found ? "1px solid var(--line)" : undefined,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 9, minWidth: 0 }}>
          <FiFolder color="var(--primary)" />
          <div style={{ minWidth: 0 }}>
            <h2 style={{ margin: 0, fontSize: 18 }}>Archivos en este ordenador</h2>
            <p className="helper" style={{ margin: 0, overflowWrap: "anywhere" }}>
              {found
                ? `${folder.data.ruta} · se abren con Word y Excel`
                : "Se abren con el Word y Excel instalados en este equipo."}
            </p>
          </div>
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          {canAddFiles && (
            <>
              <input
                ref={fileInput}
                type="file"
                multiple
                hidden
                onChange={(event) => {
                  const files = [...(event.target.files || [])];
                  event.target.value = "";
                  if (files.length) uploadMutation.mutate(files);
                }}
              />
              <button className="button-secondary" disabled={uploadMutation.isPending} onClick={() => fileInput.current?.click()}>
                <FiUploadCloud /> {uploadMutation.isPending ? "Subiendo…" : "Subir archivo"}
              </button>
              {templates.data?.plantillas?.length > 0 && (
                <select
                  className="template-select"
                  aria-label="Nuevo documento desde plantilla"
                  value=""
                  disabled={newDocMutation.isPending}
                  onChange={(event) => event.target.value && newDocMutation.mutate(event.target.value)}
                >
                  <option value="">+ Nuevo desde plantilla…</option>
                  {templates.data.plantillas.map((template) => (
                    <option key={template} value={template}>{template}</option>
                  ))}
                </select>
              )}
            </>
          )}
          <button
            className="icon-button"
            title="Actualizar"
            disabled={folder.isFetching}
            onClick={() => folder.refetch()}
          >
            <FiRefreshCw />
          </button>
        </div>
      </div>

      {status.text && (
        <p
          className={`status-message ${status.error ? "is-error" : ""}`}
          style={{ margin: 14 }}
        >
          {status.text}
        </p>
      )}

      {folder.isLoading ? (
        <p className="helper card-pad" style={{ margin: 0 }}>
          Buscando archivos en este ordenador…
        </p>
      ) : !found && folderReady ? (
        <div className="card-pad" style={{ paddingTop: 0 }}>
          <strong>Este cliente todavía no tiene archivos</strong>
          <p className="helper" style={{ margin: "4px 0 12px" }}>
            {inExcel
              ? "Se creará su carpeta en Datos adjuntos con las plantillas de Fichas Paciente."
              : "Se creará su carpeta con las plantillas cuando el cliente se añada al Excel maestro."}
          </p>
          {inExcel && templatesButton("Crear carpeta con plantillas")}
        </div>
      ) : !found ? (
        <div className="card-pad" style={{ paddingTop: 0 }}>
          <strong>No se han encontrado los archivos en este ordenador</strong>
          <p className="helper" style={{ margin: "4px 0 0" }}>
            {notFoundReason(folder.error, folder.data, originRejected)}
          </p>
          {helperActive && <div style={{ marginTop: 12 }}>{chooseButton}</div>}
        </div>
      ) : folder.data.archivos.length ? (
        <div className="data-table-wrap">
          <table className="data-table mobile-card-table">
            <thead>
              <tr>
                <th>Archivo</th>
                <th>Modificado</th>
                <th>Tamaño</th>
                <th style={{ textAlign: "right" }}>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {folder.data.archivos.map((file) => (
                <tr key={file.nombre}>
                  <td data-label="Archivo">
                    <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                      <FiFile color="var(--primary)" />
                      <strong>{file.nombre}</strong>
                    </div>
                  </td>
                  <td data-label="Modificado">
                    {new Date(file.modificado).toLocaleString("es-ES", {
                      dateStyle: "short",
                      timeStyle: "short",
                    })}
                  </td>
                  <td data-label="Tamaño">{Math.max(1, Math.round(file.tamano / 1024))} KB</td>
                  <td data-label="Acciones">
                    <div className="table-actions">
                      <button
                        className="button-secondary"
                        disabled={openMutation.isPending}
                        onClick={() => openMutation.mutate(file.nombre)}
                      >
                        <FiExternalLink /> Abrir
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="card-pad" style={{ paddingTop: 0 }}>
          <p className="helper" style={{ margin: "0 0 12px", overflowWrap: "anywhere" }}>
            La carpeta {folder.data.ruta} no contiene documentos.
          </p>
          {templatesButton("Añadir plantillas")}
        </div>
      )}
    </section>
  );
};

// En móviles y tabletas no se puede abrir la carpeta del ordenador: solo un aviso.
const DocumentsPanel = (props) =>
  isMobileDevice() ? (
    <section className="card card-pad">
      <strong>Los archivos se ven en el ordenador del Excel</strong>
      <p className="helper" style={{ margin: "4px 0 0" }}>
        Los documentos de los clientes están en la carpeta de TECA de ese ordenador y se abren con su Word y su Excel.
      </p>
    </section>
  ) : (
    <LocalFilesPanel {...props} />
  );

export default DocumentsPanel;
