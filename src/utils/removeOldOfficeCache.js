// TECA tenía un editor LibreOffice que se ejecutaba en el navegador y guardaba en cada
// equipo una copia de ~260 MB (Cache Storage + service worker en /office/). Ya no se
// usa: los documentos se abren con Word y Excel. Esto libera ese espacio.
const CACHE_PREFIX = "teca-office-runtime-";

export async function removeOldOfficeCache() {
  try {
    const registrations = (await navigator.serviceWorker?.getRegistrations?.()) || [];
    await Promise.all(
      registrations
        .filter((registration) => new URL(registration.scope).pathname.startsWith("/office/"))
        .map((registration) => registration.unregister())
    );
    if (window.caches) {
      const names = await window.caches.keys();
      await Promise.all(
        names.filter((name) => name.startsWith(CACHE_PREFIX)).map((name) => window.caches.delete(name))
      );
    }
  } catch {
    // Navegadores sin estas APIs o modo privado: no hay nada que limpiar.
  }
}
