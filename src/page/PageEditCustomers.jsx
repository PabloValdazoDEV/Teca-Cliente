import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate, useParams } from "react-router";
import { FiArrowLeft, FiPlus, FiSave, FiTrash2 } from "react-icons/fi";
import { getCustomerEdit, putCustomerEdit } from "@/API";
import PreferredCommunicationField from "@/components/PreferredCommunicationField";
import { excelRowMatches, excelToForm, folderNameProblem, formToExcelExtras, phonesToExcelColumns } from "@/utils/excelFields";
import { editLocalClient, getLocalClient, localErrorMessage, syncLocalNow } from "@/utils/localHelper";
import { useLocalHelper } from "@/utils/useLocalHelper";

import { phoneText } from "@/utils/contact";

const phoneDisplay = (phone) => phone.rawValue || phoneText(phone);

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

// Solo las columnas que han cambiado respecto a lo que se cargó: así no se reescriben
// celdas que no se han tocado (fechas en texto, nombres antiguos con puntos…).
const excelChanges = (initial, form, phoneList) => {
  const before = { nombre: initial.form.fullName.trim(), ...initial.phoneColumns, ...formToExcelExtras(initial.form) };
  const after = { nombre: form.fullName.trim(), ...phonesToExcelColumns(phoneList), ...formToExcelExtras(form) };
  return Object.fromEntries(Object.entries(after).filter(([key, value]) => value !== before[key]));
};

const emptyPersonal = { dateBirth: "", profession: "", address: "", population: "", province: "", cD: "", weight: "", height: "" };

// El nombre, los teléfonos y los datos personales de un cliente que ya está en el Excel
// maestro se editan en el Excel (desde el ordenador donde está); el servidor recibe el
// nombre y los teléfonos con la sincronización. El email y la forma de contacto se
// guardan en el servidor.
const PageEditCustomers = () => {
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [form, setForm] = useState(null);
  const [phones, setPhones] = useState([]);
  const [newPhone, setNewPhone] = useState({ label: "Móvil", rawValue: "", kind: "MOBILE" });
  const [status, setStatus] = useState("");
  const { data, isLoading, isError } = useQuery({ queryKey: ["customer-edit", id], queryFn: () => getCustomerEdit(id) });
  const helper = useLocalHelper();
  const row = data?.legacySourceRow ?? null;
  const excelManaged = row !== null;
  const canEditExcel = excelManaged && helper.excelHere;
  const excelClient = useQuery({
    queryKey: ["local-client", row],
    queryFn: () => getLocalClient(row),
    enabled: canEditExcel,
    retry: false,
  });
  const excelRow = excelClient.data?.cliente;
  // La fila del Excel tiene a otra persona (tabla ordenada o filas insertadas).
  const wrongRow = canEditExcel && excelRow && !excelRowMatches(excelRow, data);
  const initial = useRef(null);
  const [editingExcel, setEditingExcel] = useState(false);
  const lockedByExcel = excelManaged && !editingExcel;
  const openCustomer = () => navigate(`/customers/${id}`, { state: location.state ? { ...location.state, excelStatus: undefined } : undefined });

  // El formulario se rellena una sola vez: las comprobaciones en segundo plano (auxiliar,
  // Excel) no deben borrar lo que se está escribiendo.
  useEffect(() => {
    if (initial.current || !data || helper.isLoading || (canEditExcel && excelClient.isLoading) || wrongRow) return;
    const fromExcel = canEditExcel && excelRow;
    const nextForm = {
      fullName: (fromExcel ? fromExcel.nombre : data.fullName) || "",
      emailAddress: data.emailAddress || "",
      preferredCommunication: data.preferredCommunication || "",
      ...(fromExcel ? excelToForm(fromExcel) : emptyPersonal),
    };
    const nextPhones = (data.phones || []).map((phone, index) => ({ countryCode: phone.countryCode || "+34", phoneNumber: phone.phoneNumber || null, label: phone.label || (phone.kind === "LANDLINE" ? "Teléfono" : "Móvil"), rawValue: phoneDisplay(phone), kind: phone.kind || "OTHER", isCommunicationPhone: phone.isCommunicationPhone || (index === 0 && !data.phones.some((item) => item.isCommunicationPhone)) }));
    initial.current = { form: nextForm, phoneColumns: phonesToExcelColumns(nextPhones), excel: Boolean(fromExcel) };
    setEditingExcel(Boolean(fromExcel));
    setForm(nextForm);
    setPhones(nextPhones);
  }, [data, helper.isLoading, canEditExcel, excelClient.isLoading, excelRow, wrongRow]);

  const mutation = useMutation({
    mutationFn: async (phoneList) => {
      const changes = initial.current.excel ? excelChanges(initial.current, form, phoneList) : {};
      const excelEdited = Object.keys(changes).length > 0;
      if (excelEdited) await editLocalClient(row, excelRow.nombre, changes);
      await putCustomerEdit({
        id,
        fullName: form.fullName,
        emailAddress: form.emailAddress,
        preferredCommunication: form.preferredCommunication,
        PhoneNumber: phoneList,
      });
      // Sube ya al servidor el nombre y los teléfonos cambiados en el Excel.
      if (excelEdited) await syncLocalNow().catch(() => null);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["customer", id] }),
        queryClient.invalidateQueries({ queryKey: ["customer-edit", id] }),
        queryClient.invalidateQueries({ queryKey: ["customers"] }),
        queryClient.invalidateQueries({ queryKey: ["local-client", row] }),
        queryClient.invalidateQueries({ queryKey: ["local-folder"] }),
      ]);
      openCustomer();
    },
    onError: (error) => {
      // Si el Excel se llegó a cambiar, la próxima vez hay que partir de lo nuevo.
      queryClient.invalidateQueries({ queryKey: ["local-client", row] });
      setStatus(localErrorMessage(error, error.response?.data?.message || "No se han podido guardar los cambios"));
    },
  });

  // Solo se comprueba si se cambia: hay nombres antiguos del Excel que no cumplen la regla.
  const nameProblem = form && initial.current && form.fullName.trim() !== initial.current.form.fullName.trim() ? folderNameProblem(form.fullName) : null;
  const change = (event) => setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  const addPhone = () => { if (!newPhone.rawValue.trim()) return; setPhones((current) => [...current, { ...newPhone, rawValue: newPhone.rawValue.trim(), isCommunicationPhone: current.length === 0 }]); setNewPhone({ label: "Móvil", rawValue: "", kind: "MOBILE" }); };
  if (isError) return <main className="page"><div className="card empty-state">No se ha podido abrir el cliente.</div></main>;
  if (wrongRow && !initial.current) return <main className="page"><div className="card empty-state">En la fila {row} del Excel maestro ahora está «{excelRow.nombre}», no este cliente. Puede que la tabla se haya ordenado o se hayan insertado filas: deshazlo (hay copia en Pacientes\Copias TECA) antes de editar.</div></main>;
  if (canEditExcel && excelClient.isError && !initial.current) return <main className="page"><div className="card empty-state">{localErrorMessage(excelClient.error, `No se encuentra a este cliente en la fila ${row} del Excel maestro.`)}</div></main>;
  if (isLoading || !form) return <main className="page"><div className="card empty-state">Cargando datos…</div></main>;

  return (
    <main className="page" style={{ maxWidth: 980 }}>
      <button className="button-ghost" style={{ paddingLeft: 0, marginBottom: 10 }} onClick={openCustomer}><FiArrowLeft /> Volver al cliente</button>
      <header className="page-header"><div><p className="page-kicker">Datos personales</p><h1 className="page-title">Editar cliente</h1><p className="page-subtitle">{editingExcel ? "Los cambios se guardan en el Excel maestro y se envían al servidor." : "El nombre es el único campo obligatorio."}</p></div></header>
      <form className="card card-pad customer-form-card" style={{ display: "grid", gap: 22 }} onSubmit={(event) => { event.preventDefault(); setStatus(""); if (nameProblem) return; mutation.mutate(withPendingPhone(phones, newPhone)); }}>
        {lockedByExcel && (
          <p className="status-message" style={{ margin: 0 }}>
            Este cliente está en el Excel maestro: el nombre, los teléfonos y los datos personales se cambian desde el
            ordenador del Excel. Aquí puedes cambiar el email, la forma de contacto y el teléfono para avisos.
          </p>
        )}
        <section className="responsive-two" style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0,1fr))", gap: 14 }}>
          <label className="field" style={{ gridColumn: "1 / -1" }}><span>Nombre completo *</span><input required name="fullName" value={form.fullName} onChange={change} disabled={lockedByExcel} aria-invalid={Boolean(nameProblem)} />{nameProblem && <span className="status-message is-error" style={{ margin: 0 }}>{nameProblem}</span>}</label>
          <label className="field"><span>Email</span><input type="email" name="emailAddress" value={form.emailAddress} onChange={change} /></label>
          <PreferredCommunicationField value={form.preferredCommunication} onChange={change} />
          {editingExcel && (
            <>
              <label className="field"><span>Fecha de nacimiento</span><input type="date" name="dateBirth" value={form.dateBirth} onChange={change} /></label>
              <label className="field"><span>Profesión</span><input name="profession" value={form.profession} onChange={change} /></label>
              <label className="field"><span>Dirección</span><input name="address" value={form.address} onChange={change} /></label>
              <label className="field"><span>Población</span><input name="population" value={form.population} onChange={change} /></label>
              <label className="field"><span>Provincia</span><input name="province" value={form.province} onChange={change} /></label>
              <label className="field"><span>Código postal</span><input inputMode="numeric" name="cD" value={form.cD} onChange={change} /></label>
              <label className="field"><span>Peso (kg)</span><input name="weight" value={form.weight} onChange={change} /></label>
              <label className="field"><span>Altura</span><input name="height" value={form.height} onChange={change} /></label>
            </>
          )}
        </section>
        {!excelManaged && (
          <p className="helper" style={{ margin: 0 }}>
            Este cliente todavía no está en el Excel maestro. Sus datos personales se completan en el Excel cuando se añada.
          </p>
        )}

        <section style={{ display: "grid", gap: 11, paddingTop: 18, borderTop: "1px solid var(--line)" }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 18 }}>Teléfonos</h2>
            <p className="helper">{lockedByExcel ? "Marca el teléfono que se usa para los avisos de citas." : editingExcel ? "Los fijos van a la columna «Teléfono 1» del Excel y el resto a «Móvil»." : "Puedes mantener varios, etiquetarlos y escribir el dato tal como figure en el archivo antiguo."}</p>
          </div>
          {!lockedByExcel && (
            <div className="phone-entry-grid" style={{ display: "grid", gridTemplateColumns: "130px 1fr auto", gap: 9, alignItems: "end" }}>
              <label className="field"><span>Etiqueta</span><input value={newPhone.label} onChange={(event) => setNewPhone((current) => ({ ...current, label: event.target.value, kind: /casa|fijo|tel[eé]fono/i.test(event.target.value) ? "LANDLINE" : "MOBILE" }))} /></label>
              <label className="field"><span>Teléfono o anotación</span><input value={newPhone.rawValue} onChange={(event) => setNewPhone((current) => ({ ...current, rawValue: event.target.value }))} onKeyDown={addOnEnter(addPhone)} /></label>
              <button type="button" className="button-secondary" onClick={addPhone}><FiPlus /> Añadir</button>
            </div>
          )}
          {phones.map((phone, index) => (
            <div key={`${phone.rawValue}-${index}`} className="phone-list-item">
              <label className="phone-list-label">
                <input
                  type="radio"
                  name="communicationPhone"
                  aria-label="Teléfono para comunicaciones"
                  checked={phone.isCommunicationPhone}
                  onChange={() => setPhones((values) => values.map((value, position) => ({ ...value, isCommunicationPhone: position === index })))}
                />
                <span><strong>{phone.label}</strong> {phoneText(phone)}</span>
              </label>
              {!lockedByExcel && <button type="button" className="icon-button" aria-label={`Eliminar ${phone.label || "teléfono"}`} onClick={() => setPhones((values) => values.filter((_, position) => position !== index))}><FiTrash2 /></button>}
            </div>
          ))}
        </section>
        {status && <p className="status-message is-error">{status}</p>}
        <div className="form-actions"><button type="button" className="button-secondary" onClick={openCustomer}>Cancelar</button><button className="button-primary" disabled={mutation.isPending}><FiSave /> {mutation.isPending ? "Guardando…" : "Guardar cambios"}</button></div>
      </form>
    </main>
  );
};

export default PageEditCustomers;
