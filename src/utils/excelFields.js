// Correspondencia entre los campos de los formularios de TECA y las columnas del
// Excel maestro (PACIENTES.xlsm), donde viven los datos personales.

const text = (value) => (value === null || value === undefined ? "" : String(value).trim());

const comparable = (value) =>
  String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\s+/g, " ").trim();

// ¿La fila del Excel sigue siendo de este cliente? (si la tabla se ordena o se insertan
// filas, en su número de fila puede haber otra persona).
export const excelRowMatches = (excelClient, customer) =>
  [customer?.fullName, customer?.legacyFolderName].some(
    (name) => name && comparable(name) === comparable(excelClient?.nombre)
  );

// El nombre es también el de la carpeta del cliente en "Datos adjuntos": mismas reglas
// que el auxiliar y el servidor. Devuelve el motivo si no vale.
export const folderNameProblem = (name) => {
  const value = String(name || "").trim();
  if (value.length > 150) return "El nombre no puede superar 150 caracteres.";
  if (/[\\/:*?"<>|]/.test(value)) return 'El nombre no puede contener \\ / : * ? " < > |';
  if (value.endsWith(".")) return "El nombre no puede acabar en punto.";
  return null;
};

// Formulario → columnas del Excel (sin nombre ni teléfonos).
export const formToExcelExtras = (form) => ({
  fechaNacimiento: form.dateBirth || "",
  profesion: text(form.profession),
  direccion: text(form.address),
  poblacion: text(form.population),
  provincia: text(form.province).replaceAll("_", " "),
  codigoPostal: text(form.cD),
  peso: text(form.weight),
  altura: text(form.height),
});

// Cliente del Excel → campos del formulario.
export const excelToForm = (client) => ({
  dateBirth: client.fechaNacimiento || "",
  profession: client.profesion || "",
  address: client.direccion || "",
  population: client.poblacion || "",
  province: client.provincia || "",
  cD: client.codigoPostal || "",
  weight: client.peso || "",
  height: client.altura || "",
});

// Teléfonos de TECA → columnas "Teléfono 1" (fijos) y "Móvil" (el resto), igual que
// hace el servidor al añadir clientes al Excel.
export const phonesToExcelColumns = (phones = []) => {
  const phoneText = (phone) =>
    phone.rawValue ||
    (phone.phoneNumber
      ? `${phone.countryCode && phone.countryCode !== "+34" ? `${phone.countryCode} ` : ""}${phone.phoneNumber}`
      : "");
  const join = (list) => [...new Set(list.map(phoneText).filter(Boolean))].join(" / ");
  return {
    telefono1: join(phones.filter((phone) => phone.kind === "LANDLINE")),
    movil: join(phones.filter((phone) => phone.kind !== "LANDLINE")),
  };
};

export const EXCEL_PERSONAL_FIELDS = [
  ["Fecha de nacimiento", (client) => (client.fechaNacimiento ? new Date(`${client.fechaNacimiento}T00:00:00`).toLocaleDateString("es-ES") : null)],
  ["Edad", (client) => (client.edad !== null && client.edad !== undefined ? `${client.edad} años` : null)],
  ["Dirección", (client) => client.direccion],
  ["Población", (client) => client.poblacion],
  ["Provincia", (client) => client.provincia],
  ["Código postal", (client) => client.codigoPostal],
  ["Profesión", (client) => client.profesion],
  ["Peso", (client) => (client.peso ? `${client.peso} kg` : null)],
  ["Altura", (client) => client.altura],
  ["Nº hijos", (client) => client.hijos],
];
