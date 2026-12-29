import { useQuery } from "@tanstack/react-query";
import { isMobileDevice } from "@/utils/device";
import { getLocalHelperStatus } from "@/utils/localHelper";

// Estado del auxiliar de TECA en este ordenador. `excelHere` indica que aquí está el
// Excel maestro (carpeta completa y conectado con el servidor).
export function useLocalHelper(options = {}) {
  const query = useQuery({
    queryKey: ["local-helper-status"],
    queryFn: getLocalHelperStatus,
    retry: false,
    staleTime: 30_000,
    ...options,
    // En móviles y tabletas no hay auxiliar: ni se intenta.
    enabled: !isMobileDevice() && (options.enabled ?? true),
  });
  const status = query.data;
  return {
    ...query,
    // Un auxiliar antiguo puede responder sin estos datos: se trata como no disponible.
    available: Boolean(status?.estructura && status?.sincronizacion),
    // El auxiliar está en este ordenador pero no admite la dirección de esta web
    // (paquete instalado para otra dirección).
    originRejected: query.error?.code === "ORIGEN_NO_PERMITIDO",
    folderReady: Boolean(status?.estructura?.completa),
    excelHere: Boolean(status?.estructura?.completa && status?.sincronizacion?.configurada),
  };
}
