import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { FiArrowLeft, FiChevronDown, FiChevronUp, FiPlus, FiTrash2 } from "react-icons/fi";
import { postCustomerCreate } from "@/API";
import PreferredCommunicationField from "@/components/PreferredCommunicationField";
import { folderNameProblem, formToExcelExtras } from "@/utils/excelFields";
import { LOCAL_WRITE_ERRORS, localErrorMessage, syncLocalNow } from "@/utils/localHelper";
import { useLocalHelper } from "@/utils/useLocalHelper";

const initial = {
  fullName: "", dateBirth: "", emailAddress: "", preferredCommunication: "PHONE",
  profession: "", address: "", population: "", province: "", cD: "", weight: "", height: "",
};

// Un teléfono escrito pero sin pulsar "Añadir" también se guarda.
const withPendingPhone = (list, pending) =>
  pending.rawValue.trim()
    ? [...list, { ...pending, rawValue: pending.rawValue.trim(), isCommunicationPhone: list.length === 0 }]
    : list;
const addOnEnter = (add) => (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    add();
  }
};

// Errores que no se arreglan solos al reintentar.
const PERMANENT = new Set(["NOMBRE_DUPLICADO", "NOMBRE_NO_VALIDO", "DATOS_NO_VALIDOS", "CARPETA_YA_EXISTE"]);

function excelStatusFrom(resultado, id) {
  if (resultado.omitida) return "Cliente creado. Se añadirá al Excel cuando el ordenador del Excel esté listo.";
  const own = resultado.errores?.find((item) => item.id === id);
  if (own) {
    const reason = LOCAL_WRITE_ERRORS[own.error] || "No se ha podido añadir al Excel.";
    return PERMANENT.has(own.error)
      ? `Cliente creado, pero no se ha podido añadir al Excel: ${reason} Cámbiale el nombre para que se añada.`
      : `Cliente creado. ${reason} Se añadirá automáticamente con sus datos.`;
  }
  if (resultado.error) {
    return `Cliente creado. ${LOCAL_WRITE_ERRORS[resultado.error] || resultado.mensaje || ""} Se añadirá al Excel automáticamente con sus datos.`;
  }
  return "added";
}

const PageCreateCustomers = () => {
  const navigate = useNavigate();
  const [form, setForm] = useState(initial);
  const [phones, setPhones] = useState([]);
  const [phone, setPhone] = useState({ rawValue: "", label: "Móvil", kind: "MOBILE" });
  const [more, setMore] = useState(false);
  // Los datos personales se guardan en el Excel maestro: solo se piden en el ordenador
  // donde está (el servidor solo guarda nombre y contacto).
  const { excelHere } = useLocalHelper();
  const mutation = useMutation({
    mutationFn: async (data) => {
      const response = await postCustomerCreate(data);
      if (!excelHere) return { response, excelStatus: "pending" };
      try {
        // Añade ya el cliente al Excel con sus datos personales.
        // Si ahora no se puede (Excel abierto…), el auxiliar guarda los datos y reintenta.
        const { resultado } = await syncLocalNow({ [response.customer.id]: formToExcelExtras(form) });
        return { response, excelStatus: excelStatusFrom(resultado, response.customer.id) };
      } catch (error) {
        return { response, excelStatus: localErrorMessage(error, "Cliente creado; se añadirá al Excel automáticamente.") };
      }
    },
    onSuccess: ({ response, excelStatus }) =>
      navigate(`/customers/${response.customer.id}`, { state: { excelStatus } }),
  });

  const change = (event) => setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  const addPhone = () => {
    if (!phone.rawValue.trim()) return;
    setPhones((current) => [...current, { ...phone, rawValue: phone.rawValue.trim(), isCommunicationPhone: current.length === 0 }]);
    setPhone({ rawValue: "", label: "Móvil", kind: "MOBILE" });
  };

  const nameProblem = folderNameProblem(form.fullName);
  const submit = (event) => {
    event.preventDefault();
    if (nameProblem) return;
    // Al servidor solo van nombre, teléfonos, email y forma de contacto.
    mutation.mutate({
      fullName: form.fullName,
      emailAddress: form.emailAddress,
      preferredCommunication: form.preferredCommunication,
      PhoneNumber: withPendingPhone(phones, phone),
    });
  };

  return (
    <main className="page" style={{ maxWidth: 980 }}>
      <button type="button" className="button-ghost" style={{ marginBottom: 12, paddingLeft: 0 }} onClick={() => navigate("/customers")}><FiArrowLeft /> Volver a clientes</button>
      <header className="page-header"><div><p className="page-kicker">Alta de paciente</p><h1 className="page-title">Nuevo cliente</h1><p className="page-subtitle">Solo el nombre completo es imprescindible. Podrás completar lo demás cuando quieras.</p></div></header>

      <form onSubmit={submit} className="card card-pad customer-form-card" style={{ display: "grid", gap: 22 }}>
        <section style={{ display: "grid", gap: 14 }}>
          <h2 style={{ margin: 0, fontSize: 18 }}>Datos imprescindibles</h2>
          <label className="field"><span>Nombre completo *</span><input name="fullName" value={form.fullName} onChange={change} required maxLength={200} autoFocus placeholder="Nombre y apellidos" aria-invalid={Boolean(nameProblem)} />{nameProblem && <span className="status-message is-error" style={{ margin: 0 }}>{nameProblem}</span>}</label>
        </section>

        <section style={{ display: "grid", gap: 14, paddingTop: 20, borderTop: "1px solid var(--line)" }}>
          <div><h2 style={{ margin: 0, fontSize: 18 }}>Contacto <span className="helper">(opcional)</span></h2><p className="helper">Acepta números antiguos, texto libre y varios teléfonos con el mismo nombre.</p></div>
          <div className="phone-entry-grid" style={{ display: "grid", gridTemplateColumns: "130px minmax(0,1fr) auto", gap: 9, alignItems: "end" }}>
            <label className="field"><span>Etiqueta</span><input value={phone.label} onChange={(event) => setPhone((value) => ({ ...value, label: event.target.value }))} placeholder="Móvil, casa…" /></label>
            <label className="field"><span>Teléfono o anotación</span><input value={phone.rawValue} onChange={(event) => setPhone((value) => ({ ...value, rawValue: event.target.value }))} onKeyDown={addOnEnter(addPhone)} placeholder="600 123 456 / madre: 91…" /></label>
            <button type="button" className="button-secondary" onClick={addPhone}><FiPlus /> Añadir</button>
          </div>
          {phones.map((item, index) => (
            <div key={`${item.rawValue}-${index}`} className="phone-list-item">
              <label className="phone-list-label"><input type="radio" name="communicationPhone" aria-label="Teléfono para comunicaciones" checked={item.isCommunicationPhone} onChange={() => setPhones((values) => values.map((value, position) => ({ ...value, isCommunicationPhone: position === index })))} /> <span><strong>{item.label || "Teléfono"}</strong> {item.rawValue}</span></label>
              <button type="button" className="icon-button" aria-label={`Eliminar ${item.label || "teléfono"}`} onClick={() => setPhones((values) => values.filter((_, position) => position !== index))}><FiTrash2 /></button>
            </div>
          ))}
          <div className="responsive-two" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <label className="field"><span>Email</span><input type="email" name="emailAddress" value={form.emailAddress} onChange={change} /></label>
            <PreferredCommunicationField value={form.preferredCommunication} onChange={change} />
          </div>
        </section>

        {!excelHere && (
          <p className="helper" style={{ margin: 0 }}>
            Los datos personales (fecha de nacimiento, dirección, peso…) se guardan en el Excel maestro.
            El cliente se añadirá al Excel automáticamente y podrás completarlos desde el ordenador del Excel.
          </p>
        )}
        {excelHere && <button type="button" className="button-secondary" onClick={() => setMore((value) => !value)}>{more ? <FiChevronUp /> : <FiChevronDown />} {more ? "Ocultar datos opcionales" : "Añadir más datos opcionales"}</button>}
        {excelHere && more && (
          <section className="responsive-two" style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0,1fr))", gap: 14 }}>
            <label className="field"><span>Fecha de nacimiento</span><input type="date" name="dateBirth" value={form.dateBirth} onChange={change} /></label>
            <label className="field"><span>Profesión</span><input name="profession" value={form.profession} onChange={change} /></label>
            <label className="field"><span>Dirección</span><input name="address" value={form.address} onChange={change} /></label>
            <label className="field"><span>Población</span><input name="population" value={form.population} onChange={change} /></label>
            <label className="field"><span>Provincia</span><input name="province" value={form.province} onChange={change} placeholder="Madrid" /></label>
            <label className="field"><span>Código postal</span><input name="cD" inputMode="numeric" value={form.cD} onChange={change} /></label>
            <label className="field"><span>Peso (kg)</span><input type="number" min="0" name="weight" value={form.weight} onChange={change} /></label>
            <label className="field"><span>Altura</span><input name="height" value={form.height} onChange={change} placeholder="1,70" /></label>
          </section>
        )}

        {mutation.isError && <p className="status-message is-error">{mutation.error.response?.data?.message || "No se ha podido crear el cliente"}</p>}
        <div className="form-actions"><button type="button" className="button-secondary" onClick={() => navigate("/customers")}>Cancelar</button><button className="button-primary" disabled={mutation.isPending}>{mutation.isPending ? (excelHere ? "Creando y añadiendo al Excel…" : "Creando…") : "Crear cliente"}</button></div>
      </form>
    </main>
  );
};

export default PageCreateCustomers;
