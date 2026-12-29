/* eslint-disable react/prop-types */
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FiAlertTriangle, FiCheckCircle, FiChevronDown, FiChevronUp, FiDownload, FiFolder, FiLink, FiRefreshCw, FiSearch } from "react-icons/fi";
import { absoluteApiUrl, createSyncDevice } from "@/API";
import { useAuth } from "@/context/AuthContext";
import {
  chooseLocalTecaFolder,
  configureLocalSync,
  localErrorMessage,
  syncLocalNow,
} from "@/utils/localHelper";
import { useLocalHelper } from "@/utils/useLocalHelper";

const when = (iso) =>
  iso ? new Date(iso).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" }) : "nunca";

// Qué carpeta hay que elegir: la principal, la que contiene estas tres.
const FolderGuide = () => (
  <div className="excel-folder-guide">
    <p className="helper" style={{ margin: "0 0 6px" }}>
      Elige la <strong>carpeta principal</strong>: la que contiene estas tres carpetas (no una de ellas ni la de un cliente).
    </p>
    <pre>{`📁 Carpeta principal   ← esta
   ├─ 📁 Pacientes         (con PACIENTES.xlsm)
   ├─ 📁 Fichas Paciente   (plantillas)
   └─ 📁 Datos adjuntos    (una carpeta por cliente)`}</pre>
  </div>
);

const isWindows = typeof navigator !== "undefined" && /Windows/i.test(navigator.userAgent);

// Descarga del instalador (un solo .exe que se instala con doble clic).
const InstallHelper = ({ update = false }) =>
  isWindows ? (
    <div style={{ display: "grid", gap: 10 }}>
      <span>
        {update
          ? "Descarga e instala la versión nueva del auxiliar de TECA (conserva la carpeta y la conexión):"
          : "Para abrir los archivos con Word/Excel y usar el Excel de pacientes en este ordenador, instala el auxiliar de TECA. Solo hay que hacerlo una vez y solo en el ordenador del Excel."}
      </span>
      <div>
        <a className="button-primary" href={`${absoluteApiUrl()}/descargas/auxiliar-windows`} download>
          <FiDownload /> Descargar el instalador
        </a>
      </div>
      <ol className="helper" style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 4 }}>
        <li>Cuando termine la descarga, ábrelo (doble clic). Si el navegador pregunta, elige «Conservar».</li>
        <li>Si Windows avisa, pulsa «Más información» → «Ejecutar de todas formas».</li>
        <li>Se instala solo y vuelve a abrir TECA. Si pregunta por el acceso a la red local, pulsa «Permitir».</li>
      </ol>
    </div>
  ) : (
    <span>El auxiliar de TECA solo está disponible para Windows. En este ordenador los clientes y las citas se ven igualmente.</span>
  );

// Pasos para dejar listo el ordenador del Excel, con los hechos marcados.
const SETUP_STEPS = [
  "Instalar el auxiliar de TECA en este ordenador",
  "Elegir la carpeta principal de TECA",
  "Conectar con el servidor (lo hace un administrador)",
];

const SetupSteps = ({ done }) => (
  <ol className="excel-setup-steps">
    {SETUP_STEPS.map((label, index) => {
      const state = index < done ? "done" : index === done ? "current" : "todo";
      return (
        <li key={label} className={`is-${state}`}>
          <span className="excel-setup-dot">{state === "done" ? <FiCheckCircle /> : index + 1}</span>
          <span>{label}</span>
        </li>
      );
    })}
  </ol>
);

function syncSummary(result) {
  if (!result) return "";
  if (result.omitida === "SIN_CONFIGURAR") return "Este ordenador todavía no está conectado con el servidor.";
  if (result.omitida === "SIN_CARPETA") return "Falta elegir la carpeta principal de TECA.";
  if (result.error) return result.mensaje || "No se ha podido sincronizar.";
  const parts = [`${result.enviados} cambio(s) del Excel enviados`];
  if (result.anadidos) parts.push(`${result.anadidos} cliente(s) de TECA añadidos al Excel`);
  if (result.errores?.length) parts.push(`${result.errores.length} cliente(s) no se han podido añadir`);
  return parts.join(" · ");
}

// Carpeta de TECA (Excel maestro, plantillas y archivos de clientes) en este ordenador.
// Se muestra como una barra de una línea con el estado; los detalles y las acciones
// (elegir carpeta, conectar con el servidor, sincronizar) se despliegan debajo.
const ExcelComputerCard = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const isAdmin = ["ADMIN", "SUPERADMIN"].includes(user?.role);
  const helper = useLocalHelper({ refetchInterval: 10_000 });
  const [message, setMessage] = useState({ text: "", error: false });
  const [open, setOpen] = useState(false);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["local-helper-status"] });
  const fail = (fallback) => (error) =>
    setMessage({ text: localErrorMessage(error, error.response?.data?.message || fallback), error: true });

  const chooseFolder = useMutation({
    mutationFn: chooseLocalTecaFolder,
    onMutate: () =>
      setMessage({
        text: "Se ha abierto una ventana para elegir la carpeta. Si no la ves, búscala en la barra de tareas de Windows (abajo).",
        error: false,
      }),
    onSuccess: (result) => {
      setMessage(result.cancelado ? { text: "", error: false } : { text: `Carpeta principal: ${result.carpetaTeca}`, error: false });
      refresh();
      queryClient.invalidateQueries({ queryKey: ["local-folder"] });
    },
    onError: (error) =>
      error.code === "ESTRUCTURA_NO_VALIDA"
        ? setMessage({ text: `Esa no es la carpeta principal de TECA (le falta: ${error.data.faltan.join(", ")}). Elige la carpeta que contiene Pacientes, Fichas Paciente y Datos adjuntos.`, error: true })
        : fail("No se ha podido elegir la carpeta.")(error),
  });

  const connect = useMutation({
    mutationFn: async () => {
      const { token } = await createSyncDevice("Ordenador del Excel");
      return configureLocalSync(absoluteApiUrl(), token);
    },
    onMutate: () => setMessage({ text: "Conectando este ordenador con el servidor…", error: false }),
    onSuccess: () => {
      setMessage({ text: "Ordenador conectado. Los clientes del Excel se están enviando al servidor.", error: false });
      refresh();
    },
    onError: fail("No se ha podido conectar este ordenador."),
  });

  const sync = useMutation({
    mutationFn: () => syncLocalNow(),
    onMutate: () => setMessage({ text: "Sincronizando…", error: false }),
    onSuccess: ({ resultado }) => {
      setMessage({ text: syncSummary(resultado), error: Boolean(resultado.error || resultado.errores?.length) });
      refresh();
      queryClient.invalidateQueries({ queryKey: ["customers"] });
    },
    onError: fail("No se ha podido sincronizar."),
  });

  const status = helper.data;
  const estructura = status?.estructura;
  const sincronizacion = status?.sincronizacion;
  const busy = chooseFolder.isPending || connect.isPending || sync.isPending;

  // Pasos hechos (0-3) para dejar listo este ordenador.
  const stepsDone = !helper.available ? 0 : !estructura.completa ? 1 : !sincronizacion.configurada ? 2 : 3;

  // Estado resumido para la barra.
  let summary;
  let ok = false;
  if (helper.isLoading) summary = "Comprobando…";
  else if (helper.originRejected) summary = "El auxiliar no admite esta dirección";
  else if (!helper.available) summary = "No disponible en este ordenador";
  else if (!estructura.elegida) summary = "Paso 2 de 3: elegir la carpeta";
  else if (!estructura.completa) summary = "Paso 2 de 3: la carpeta elegida está incompleta";
  else if (!sincronizacion.configurada) summary = "Paso 3 de 3: conectar con el servidor";
  else if (sincronizacion.ultimoError) summary = "Error al sincronizar";
  else {
    summary = `Conectada · ${estructura.carpetaTeca.split(/[\\/]/).filter(Boolean).at(-1)}`;
    ok = true;
  }
  const needsFolder = helper.available && !estructura.elegida;

  return (
    <section className="card excel-folder-card">
      <div className="excel-folder-bar">
        {ok ? <FiCheckCircle color="var(--primary)" /> : helper.isLoading ? <FiFolder color="var(--muted)" /> : <FiAlertTriangle color="#b54708" />}
        <div className="excel-folder-bar-text">
          <strong>Carpeta de TECA</strong>
          <span className="helper">{summary}</span>
          {message.text && !open && (
            <span className={message.error ? "excel-folder-bar-error" : "helper excel-folder-hint"}>{message.text}</span>
          )}
        </div>
        {needsFolder ? (
          <button className="button-primary" disabled={busy} onClick={() => chooseFolder.mutate()}>
            <FiSearch /> {chooseFolder.isPending ? "Eligiendo…" : "Elegir carpeta"}
          </button>
        ) : (
          <button
            className="button-ghost"
            disabled={helper.isLoading}
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
          >
            {helper.available ? "Opciones" : isWindows ? "Instalar en este ordenador" : "Ver por qué"} {open ? <FiChevronUp /> : <FiChevronDown />}
          </button>
        )}
      </div>

      {(open || needsFolder) && !helper.isLoading && (
        <div className="excel-folder-panel">
          {stepsDone < 3 && <SetupSteps done={stepsDone} />}
          {needsFolder ? (
            <FolderGuide />
          ) : !helper.available ? (
            <>
              {helper.originRejected ? (
                <>
                  <p className="status-message is-error" style={{ margin: 0 }}>
                    El auxiliar de TECA está instalado en este ordenador, pero no admite esta dirección
                    ({window.location.origin}).
                  </p>
                  <InstallHelper update />
                </>
              ) : !window.isSecureContext ? (
                <p className="status-message is-error" style={{ margin: 0 }}>
                  Esta página se ha abierto por http ({window.location.host}) y el navegador no la deja hablar con el
                  auxiliar. Ábrela con https (https://{window.location.host}) o, en el propio ordenador, con
                  localhost.
                </p>
              ) : (
                <div style={{ display: "grid", gap: 12 }}>
                  <InstallHelper />
                  <details className="helper">
                    <summary style={{ cursor: "pointer" }}>¿Ya está instalado y sigue sin aparecer?</summary>
                    <div style={{ display: "grid", gap: 6, marginTop: 8 }}>
                      <span>1. Que está abierto. Al abrir{" "}
                        <a href="http://127.0.0.1:47800/estado" target="_blank" rel="noreferrer">http://127.0.0.1:47800/estado</a>{" "}
                        debe salir un texto; si dice «No se puede acceder», vuelve a abrir el instalador o reinicia el ordenador.</span>
                      <span>2. Que el navegador tiene permiso: icono a la izquierda de la dirección → Configuración del sitio →
                        «Acceso a la red local» → Permitir. Después pulsa «Comprobar de nuevo».</span>
                    </div>
                  </details>
                </div>
              )}
              <div>
                <button className="button-secondary" disabled={helper.isFetching} onClick={() => helper.refetch()}>
                  <FiRefreshCw /> Comprobar de nuevo
                </button>
              </div>
            </>
          ) : (
            <>
              {!estructura.completa && <FolderGuide />}
              <div className="excel-folder-details">
                <div>
                  <span className="helper">Carpeta principal</span>
                  <strong style={{ overflowWrap: "anywhere" }}>
                    {estructura.completa
                      ? estructura.carpetaTeca
                      : `${estructura.carpetaTeca} — falta: ${estructura.faltan.join(", ")}`}
                  </strong>
                </div>
                <div>
                  <span className="helper">Servidor</span>
                  <strong>
                    {sincronizacion.configurada
                      ? `Conectado · última sincronización ${when(sincronizacion.ultima)}`
                      : isAdmin
                        ? "Sin conectar"
                        : "Sin conectar (pide a un administrador que lo conecte)"}
                  </strong>
                </div>
              </div>
              {stepsDone === 3 && (
                <p className="helper" style={{ margin: 0 }}>
                  Se sincroniza solo, sin pulsar nada: al guardar el Excel, al crear o editar clientes desde TECA y
                  cada 3 minutos. Los clientes creados en otros ordenadores se añaden al Excel, con su carpeta y sus
                  fichas, en menos de un minuto (con este ordenador encendido y PACIENTES.xlsm cerrado).
                </p>
              )}
              {sincronizacion.ultimoError && <p className="status-message is-error" style={{ margin: 0 }}>{sincronizacion.ultimoError}</p>}
              {message.text && <p className={`status-message ${message.error ? "is-error" : ""}`} style={{ margin: 0 }}>{message.text}</p>}
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <button className={estructura.completa ? "button-secondary" : "button-primary"} disabled={busy} onClick={() => chooseFolder.mutate()}>
                  <FiSearch /> {chooseFolder.isPending ? "Eligiendo…" : "Cambiar carpeta"}
                </button>
                {estructura.completa && isAdmin && (
                  <button className={sincronizacion.configurada ? "button-secondary" : "button-primary"} disabled={busy} onClick={() => connect.mutate()}>
                    <FiLink /> {sincronizacion.configurada ? "Volver a conectar" : "Conectar con el servidor"}
                  </button>
                )}
                {estructura.completa && sincronizacion.configurada && (
                  <button className="button-secondary" disabled={busy} onClick={() => sync.mutate()}>
                    <FiRefreshCw /> {sync.isPending ? "Sincronizando…" : "Sincronizar ahora"}
                  </button>
                )}
              </div>
              {estructura.completa && (
                <details>
                  <summary className="helper" style={{ cursor: "pointer" }}>¿Qué carpeta hay que elegir?</summary>
                  <div style={{ marginTop: 8 }}><FolderGuide /></div>
                </details>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
};

export default ExcelComputerCard;
