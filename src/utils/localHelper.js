// Comunicación con el auxiliar local de TECA (Teca-Auxiliar), que abre los documentos
// de la carpeta principal de TECA con el Word/Excel del ordenador. Si no está instalado o no está
// en marcha, la conexión a 127.0.0.1 falla enseguida y la app sigue funcionando.
const HELPER_URL = (
  import.meta.env.VITE_TECA_AUXILIAR_URL || "http://127.0.0.1:47800"
).replace(/\/$/, "");

export class LocalHelperUnavailableError extends Error {
  constructor() {
    super("El auxiliar de TECA no está activo en este ordenador");
    this.name = "LocalHelperUnavailableError";
  }
}

async function request(path, { body, timeoutMs = 6000 } = {}) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  let response;
  try {
    response = await fetch(`${HELPER_URL}${path}`, {
      method: body ? "POST" : "GET",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch {
    // Conexión rechazada, tiempo agotado o permiso de red local denegado.
    throw new LocalHelperUnavailableError();
  } finally {
    window.clearTimeout(timer);
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || `HTTP ${response.status}`);
    error.code = data.error;
    error.data = data;
    throw error;
  }
  return data;
}

export const getLocalHelperStatus = () => request("/estado");

// Devuelve { estructura, encontrada, carpeta, ruta, archivos } para el primer nombre de
// carpeta que exista en <carpeta principal>\Datos adjuntos.
export const findLocalPatientFolder = (folderNames) =>
  request("/carpeta", {
    body: { candidatos: [...new Set(folderNames.filter(Boolean))] },
  });

export const openLocalFile = (folder, fileName) =>
  // Abrir puede tardar un poco en un ordenador lento mientras arranca Word/Excel.
  request("/abrir", { body: { carpeta: folder, archivo: fileName }, timeoutMs: 20000 });

// Abre en el ordenador la ventana "Buscar carpeta" para elegir la carpeta principal de
// TECA (con Pacientes, Fichas Paciente y Datos adjuntos). Espera a que la persona elija
// o cancele: { cancelado } o { carpetaTeca }.
export const chooseLocalTecaFolder = () =>
  request("/elegir-carpeta", { body: {}, timeoutMs: 10 * 60 * 1000 });

// Crea la carpeta del cliente en Datos adjuntos (o completa la que hay) copiando las
// plantillas de Fichas Paciente. Nunca sobrescribe archivos.
export const createLocalClientFolder = (carpeta) =>
  request("/carpeta/plantillas", { body: { carpeta }, timeoutMs: 30000 });

// Plantillas de "Fichas Paciente".
export const listLocalTemplates = () => request("/plantillas");

// Copia una plantilla a la carpeta del cliente ("FICHA 2.XLS" si ya existe) y la abre.
export const createFromTemplate = (carpeta, plantilla) =>
  request("/carpeta/nuevo", { body: { carpeta, plantilla }, timeoutMs: 30000 });

// Sube un archivo a la carpeta del cliente. Nunca sobrescribe: si el nombre existe se
// guarda como "nombre (2).ext". Devuelve { nombre } con el nombre final.
export async function uploadLocalFile(carpeta, file) {
  const params = new URLSearchParams({ carpeta, archivo: file.name });
  let response;
  try {
    response = await fetch(`${HELPER_URL}/carpeta/subir?${params}`, {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: file,
    });
  } catch {
    throw new LocalHelperUnavailableError();
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || `HTTP ${response.status}`);
    error.code = data.error;
    error.data = data;
    throw error;
  }
  return data;
}

// Cliente del Excel maestro por su número de fila.
export const getLocalClient = (fila) =>
  request(`/clientes/fila?fila=${encodeURIComponent(fila)}`);

// Edita la fila del cliente en el Excel. `nombreActual` evita tocar otra fila si la
// tabla se ha reordenado.
export const editLocalClient = (fila, nombreActual, cambios) =>
  request("/clientes/editar", { body: { fila, nombreActual, cambios }, timeoutMs: 60000 });

// Conecta el auxiliar con el servidor de TECA (dirección de la API y token del equipo).
export const configureLocalSync = (api, token) =>
  request("/sincronizacion/configurar", { body: { api, token }, timeoutMs: 30000 });

// Sincroniza ya. `extras`: datos del Excel de clientes recién creados en este equipo,
// por id de TECA ({ [id]: { poblacion, peso, … } }).
export const syncLocalNow = (extras = {}) =>
  request("/sincronizar", { body: { extras }, timeoutMs: 120000 });

// Mensajes para los errores del auxiliar al escribir en el Excel.
export const LOCAL_WRITE_ERRORS = {
  EXCEL_ABIERTO: "Cierra PACIENTES.xlsm en Excel y vuelve a guardar.",
  FILA_CAMBIADA:
    "En el Excel ya no está este cliente en su fila (¿se ha ordenado la tabla?). No se ha guardado nada.",
  EXCEL_CAMBIADO: "El Excel ha cambiado mientras se guardaba. Vuelve a intentarlo.",
  NOMBRE_DUPLICADO: "Ya hay otro cliente con ese nombre en el Excel.",
  NOMBRE_NO_VALIDO: 'El nombre no puede contener \\ / : * ? " < > | ni acabar en punto.',
  CARPETA_YA_EXISTE: "Ya existe una carpeta con ese nombre en Datos adjuntos.",
  CARPETA_EN_USO: "Cierra los archivos de este cliente para poder cambiarle el nombre.",
  SIN_CARPETA: "Elige la carpeta de TECA en Clientes.",
  TIPO_NO_PERMITIDO: "Por seguridad no se pueden subir programas, scripts ni accesos directos (.exe, .bat, .lnk…).",
  RUTA_NO_VALIDA: "El nombre del archivo no es válido. Cámbiale el nombre y vuelve a subirlo.",
  ARCHIVO_DEMASIADO_GRANDE: "El archivo supera 500 MB.",
  ARCHIVO_VACIO: "El archivo está vacío.",
  PLANTILLA_NO_ENCONTRADA: "Esa plantilla ya no está en Fichas Paciente.",
};

export const localErrorMessage = (error, fallback) =>
  error instanceof LocalHelperUnavailableError
    ? "El auxiliar de TECA no está activo en este ordenador."
    : LOCAL_WRITE_ERRORS[error?.code] || error?.data?.mensaje || fallback;
