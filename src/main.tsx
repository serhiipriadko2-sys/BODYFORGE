import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './fonts.css';
import './index.css';
import './forge.css';
import './world.css';
import './premium.css';
import './appearance.css';
import './pulseArmory.css';
import './neonPulseV2.css';
import { applyAppearance, loadAppearance } from './lib/appearance';

applyAppearance(loadAppearance().settings);
const Entry = React.lazy(() => import('./components/ProfileEntryRoot'));
class EntryLoadBoundary extends React.Component<React.PropsWithChildren,{failed:boolean}> {
  state={failed:false};
  static getDerivedStateFromError(){return {failed:true}}
  render(){return this.state.failed?<main className="storage-recovery" data-storage-status="unavailable" data-entry-route="blocked" data-entry-reason="entry-load"><section className="storage-panel"><h1>Не удалось открыть игру</h1><p role="alert">Загрузка остановлена. Не очищай сохранения браузера.</p><button type="button" onClick={()=>location.reload()}>Открыть заново</button></section></main>:this.props.children}
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <EntryLoadBoundary><React.Suspense fallback={<main role="status">Проверяем хранилище…</main>}><Entry legacy={<App />}/></React.Suspense></EntryLoadBoundary>
  </React.StrictMode>,
);
