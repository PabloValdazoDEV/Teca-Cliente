// Móviles y tabletas (incluido el iPad, que se presenta como Mac con pantalla táctil):
// en ellos no se puede instalar el auxiliar de TECA, así que no se busca ni se ofrece.
export const isMobileDevice = () => {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
};
