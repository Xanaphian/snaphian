// Sohbet ve Eşlik et bağlantılarının nabzı. Bilgisayar uykudan dönünce ya da ağ değişince WebSocket
// "açık" görünmeye devam eder ama ölüdür: mesajlar gelmez, kapandı olayı da dakikalarca gelmez.
// Sunucuya aralıkla ping gider; yanıt gelmezse bağlantı kopmuş sayılır ve yeniden kurulur.

const EVERY_MS = 25_000;
const WAIT_MS = 10_000;

/** Kimlik doğrulandıktan sonra çağrılır. Bağlantı kapanınca kendiliğinden durur. */
export function heartbeat(sock: WebSocket, everyMs = EVERY_MS, waitMs = WAIT_MS) {
  let last = Date.now();
  let timer = 0;
  sock.addEventListener("message", () => (last = Date.now()));
  const stop = () => {
    clearInterval(tick);
    clearTimeout(timer);
  };
  sock.addEventListener("close", stop);
  const tick = window.setInterval(() => {
    if (sock.readyState !== WebSocket.OPEN) return stop();
    const sent = Date.now();
    sock.send('{"t":"ping"}');
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (last >= sent) return;
      stop();
      // Ölü bağlantıda close() olayı geç gelir: kopuşu hemen bildir (sonraki gerçek olay yok sayılır)
      const lost = sock.onclose;
      lost?.call(sock, new CloseEvent("close", { code: 1006 }));
      sock.close();
    }, waitMs);
  }, everyMs);
}
