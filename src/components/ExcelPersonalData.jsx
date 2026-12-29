/* eslint-disable react/prop-types */
import { useQuery } from "@tanstack/react-query";
import { EXCEL_PERSONAL_FIELDS, excelRowMatches } from "@/utils/excelFields";
import { getLocalClient, LocalHelperUnavailableError } from "@/utils/localHelper";
import { useLocalHelper } from "@/utils/useLocalHelper";

const Field = ({ label, value }) => (
  <div>
    <p className="helper" style={{ margin: 0 }}>{label}</p>
    <strong>{value || "—"}</strong>
  </div>
);

// Datos personales del cliente. El email y la forma de contacto están en el servidor;
// el resto vive en el Excel maestro y solo se ve desde el ordenador donde está.
const ExcelPersonalData = ({ customer }) => {
  const helper = useLocalHelper();
  const row = customer.legacySourceRow;
  const excelClient = useQuery({
    queryKey: ["local-client", row],
    queryFn: () => getLocalClient(row),
    enabled: Boolean(row && helper.folderReady),
    retry: false,
  });

  let excelContent;
  if (!row) {
    excelContent = (
      <p className="helper" style={{ margin: 0 }}>
        Pendiente de añadirse al Excel maestro. Se añadirá automáticamente desde el ordenador del Excel.
      </p>
    );
  } else if (helper.isLoading || excelClient.isLoading) {
    excelContent = <p className="helper" style={{ margin: 0 }}>Leyendo el Excel maestro…</p>;
  } else if (!helper.folderReady || excelClient.error instanceof LocalHelperUnavailableError) {
    excelContent = (
      <p className="helper" style={{ margin: 0 }}>
        Los datos personales están en el Excel maestro y solo se pueden ver desde el ordenador del Excel.
      </p>
    );
  } else if (excelClient.isError) {
    excelContent = (
      <p className="status-message is-error" style={{ margin: 0 }}>
        No se encuentra a este cliente en la fila {row} del Excel maestro.
      </p>
    );
  } else if (!excelRowMatches(excelClient.data.cliente, customer)) {
    excelContent = (
      <p className="status-message is-error" style={{ margin: 0 }}>
        En la fila {row} del Excel maestro ahora está «{excelClient.data.cliente.nombre}», no este cliente. Puede que
        la tabla se haya ordenado o se hayan insertado filas: deshazlo (hay copia en Pacientes\Copias TECA).
      </p>
    );
  } else {
    excelContent = (
      <div className="responsive-two" style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0,1fr))", gap: 18 }}>
        {EXCEL_PERSONAL_FIELDS.map(([label, read]) => (
          <Field key={label} label={label} value={read(excelClient.data.cliente)} />
        ))}
      </div>
    );
  }

  return (
    <section className="card card-pad" style={{ display: "grid", gap: 20 }}>
      <div className="responsive-two" style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0,1fr))", gap: 18 }}>
        <Field label="Email" value={customer.emailAddress} />
        <Field label="Fila en el Excel" value={row ? String(row) : "Pendiente"} />
      </div>
      <div style={{ paddingTop: 18, borderTop: "1px solid var(--line)", display: "grid", gap: 12 }}>
        <h2 style={{ margin: 0, fontSize: 16 }}>Datos del Excel maestro</h2>
        {excelContent}
      </div>
    </section>
  );
};

export default ExcelPersonalData;
