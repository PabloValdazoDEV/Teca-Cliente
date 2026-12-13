import { useQuery } from "@tanstack/react-query";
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
  });
  const status = query.data;
  return {
    ...query,
    available: Boolean(status),
    folderReady: Boolean(status?.estructura?.completa),
    excelHere: Boolean(status?.estructura?.completa && status?.sincronizacion?.configurada),
  };
}
