import { Camera, CameraIcon, RefreshCw, Scan, ZoomIn } from 'lucide-react';
import type { CameraDeviceOption, CameraSource, CameraZoom, CameraSelectionVerification } from '../lib/camera';
import { cameraZoomCopy } from '../lib/cameraZoomCopy';

interface CameraControlsProps {
  source: CameraSource;
  verification: CameraSelectionVerification;
  devices: CameraDeviceOption[];
  zoom: CameraZoom | null;
  active: boolean;
  busy: boolean;
  message: string;
  fullFrame: boolean;
  onToggleFullFrame: () => void;
  onChoose: (source: CameraSource) => void;
  onRefresh: () => void;
  onZoom: (value: number) => void;
}

const same = (a: CameraSource, b: CameraSource) => a.kind === b.kind && a.value === b.value;

export default function CameraControls({
  source, verification, devices, zoom, active, busy, message, fullFrame, onToggleFullFrame,
  onChoose, onRefresh, onZoom,
}: CameraControlsProps) {
  const wide = devices.find((camera) => camera.ultraWide);
  const main = devices.find((camera) =>
    !camera.ultraWide && /back|rear|environment|задн|основн/i.test(camera.label));
  const mismatch = active && verification === 'mismatch';
  const selectedWide = !mismatch && ((source.kind === 'device' && source.value === wide?.deviceId) ||
    Boolean(active && zoom && zoom.current < .92 && (source.kind !== 'facing' || source.value === 'environment')));
  const canOpticalWide = Boolean(active && zoom && zoom.min < .95 &&
    (source.kind !== 'facing' || source.value === 'environment'));
  const wideAvailable = Boolean(wide || canOpticalWide);
  const frontZoom = active && !mismatch && source.kind === 'facing' && source.value === 'user' ? zoom : null;
  const selectedFront = !mismatch && same(source, { kind: 'facing', value: 'user' });
  const selectedMain = !mismatch && !selectedWide && (
    same(source, { kind: 'facing', value: 'environment' }) ||
    (source.kind === 'device' && source.value === main?.deviceId)
  );
  const canChange = !busy;

  return (
    <div className="camera-control-deck" aria-label="Настройки камеры"
      data-camera-source-verification={active ? verification : 'idle'}>
      <div className="camera-control-header">
        <div><Camera size={18}/><strong>ОБЪЕКТИВ КАМЕРЫ</strong></div>
        <button type="button" className="camera-refresh" onClick={onRefresh}
          disabled={busy} aria-label="Обновить список камер" title="Проверить доступные камеры">
          <RefreshCw size={15} /> ОБНОВИТЬ
        </button>
      </div>
      <div className="camera-lenses" role="group" aria-label="Выбор объектива">
        <button type="button" className={selectedFront ? 'selected' : ''}
          disabled={!canChange} aria-pressed={selectedFront}
          onClick={() => onChoose({ kind: 'facing', value: 'user' })}>
          <Camera size={19}/><strong>СЕЛФИ</strong><small>{frontZoom ? cameraZoomCopy(frontZoom.current).text : 'Передняя'}</small>
        </button>
        <button type="button" className={selectedMain ? 'selected' : ''}
          disabled={!canChange} aria-pressed={selectedMain}
          onClick={() => onChoose(main ? { kind: 'device', value: main.deviceId } : { kind: 'facing', value: 'environment' })}>
          <CameraIcon size={19}/><strong>ОСНОВНАЯ</strong><small>1× / задняя</small>
        </button>
        <button type="button" className={selectedWide ? 'selected' : ''}
          disabled={!canChange || !wideAvailable} aria-pressed={selectedWide}
          onClick={() => wide ? onChoose({ kind: 'device', value: wide.deviceId }) : zoom && onZoom(zoom.min)}>
          <Scan size={19}/><strong>ШИРОКАЯ</strong><small>{wide ? 'Широкий объектив' : canOpticalWide && zoom ? `От ${cameraZoomCopy(zoom.min).text}` : 'НЕТ ДОСТУПА'}</small>
        </button>
      </div>
      {devices.length > 0 && (
        <label className="camera-source-select">
          <span>ОБНАРУЖЕННЫЕ КАМЕРЫ</span>
          <select value={!mismatch && source.kind === 'device' ? source.value : ''} disabled={!canChange}
            onChange={(event) => {
              const id = event.target.value;
              onChoose(id ? { kind: 'device', value: id } : { kind: 'facing', value: 'environment' });
            }}>
            <option value="">По умолчанию</option>
            {devices.map((camera) => (
              <option key={camera.deviceId} value={camera.deviceId}>
                {camera.ultraWide ? 'Широкий · ' : ''}{camera.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {active && zoom && (
        <label className="camera-zoom-control">
          <span><ZoomIn size={15}/> МАСШТАБ <strong>{cameraZoomCopy(zoom.current).text}</strong></span>
          <input aria-label="Масштаб камеры" aria-valuetext={cameraZoomCopy(zoom.current).spoken} type="range" min={zoom.min}
            max={zoom.max} step={zoom.step} value={zoom.current}
            disabled={busy} onChange={(event) => onZoom(Number(event.target.value))}/>
          <small>{cameraZoomCopy(zoom.min).text} <span>{cameraZoomCopy(zoom.max).text}</span></small>
        </label>
      )}
      <button type="button" className={`camera-frame-toggle${fullFrame ? ' selected' : ''}`}
        aria-pressed={fullFrame} onClick={onToggleFullFrame}>
        <Scan size={15} aria-hidden="true"/> ПОКАЗАТЬ ВЕСЬ КАДР
        <small aria-hidden="true">{fullFrame ? 'Включено' : 'Выключено'}</small>
      </button>
      <p className="camera-control-help" role="status">
        {message || (selectedFront
          ? frontZoom
            ? frontZoom.current === frontZoom.min
              ? 'Установлен минимальный масштаб селфи-камеры.'
              : 'Нажми «Селфи», чтобы вернуть минимальный масштаб и весь кадр.'
            : active
              ? 'Браузер не сообщил доступный зум. Проверь положение телефона по подсказке ниже.'
              : 'При старте попробуем минимальный доступный зум селфи-камеры.'
          : wideAvailable
            ? 'Можно выбрать широкий объектив или уменьшить масштаб, если это поддерживает камера.'
            : 'Доступные объективы и масштаб зависят от камеры и браузера.')}
      </p>
    </div>
  );
}
