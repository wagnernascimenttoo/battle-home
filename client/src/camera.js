// Acesso à câmera e aos sensores de movimento.
export async function startCamera(video, facing = 'environment', [width, height] = [1280, 720]) {
  stopCamera(video);
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Este navegador não dá acesso à câmera. Use HTTPS e Chrome/Safari atualizados.');
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: facing }, width: { ideal: width }, height: { ideal: height }, frameRate: { ideal: 30 } },
  });
  video.srcObject = stream;
  video.muted = true;
  video.setAttribute('playsinline', '');
  await video.play();
  video.classList.toggle('mirror', facing === 'user');
  return stream;
}

export function stopCamera(video) {
  const s = video.srcObject;
  if (s) for (const t of s.getTracks()) t.stop();
  video.srcObject = null;
}

// iOS exige pedido explícito (num toque do usuário) para giroscópio.
export async function requestMotionPermission() {
  const D = window.DeviceOrientationEvent;
  if (D && typeof D.requestPermission === 'function') {
    const orientation = D.requestPermission();
    // acelerômetro (passos balançam a arma): opcional, pedido no mesmo toque
    window.DeviceMotionEvent?.requestPermission?.().catch(() => {});
    return (await orientation) === 'granted';
  }
  return 'DeviceOrientationEvent' in window;
}
