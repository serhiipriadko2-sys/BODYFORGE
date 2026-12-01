import React from 'react';
import ReactDOM from 'react-dom/client';
import {LegacyCutoverRoot} from '../components/LegacyCutoverRoot';
import {browserCutoverPort,cutoverAddressAllowed} from '../lib/profileCutoverBrowser';
import {CUTOVER_NAMESPACE} from '../lib/profileCutoverMetadata';
import {createPackedProfileStore} from '../lib/profilePartitionStore';
import '../fonts.css';
import '../index.css';
import '../forge.css';
import '../world.css';
import '../premium.css';
import '../appearance.css';
import '../pulseArmory.css';
import '../neonPulseV2.css';

declare const __BODYFORGE_CUTOVER_BUILD__:boolean;
const compiled=typeof __BODYFORGE_CUTOVER_BUILD__!=='undefined'&&__BODYFORGE_CUTOVER_BUILD__===true&&import.meta.env.PROD;
const node=document.getElementById('root');
if(node){
  if(!cutoverAddressAllowed(compiled,globalThis.isSecureContext===true,location.href)){
    node.textContent='Проверка переключения доступна только в специальной локальной сборке.';
    node.dataset.cutoverState='blocked';
  }else{
    try{
      const store=createPackedProfileStore(indexedDB,CUTOVER_NAMESPACE),port=browserCutoverPort();
      ReactDOM.createRoot(node).render(<React.StrictMode><LegacyCutoverRoot store={store} port={port}/></React.StrictMode>);
    }catch{node.textContent='Не удалось проверить хранилище.';node.dataset.cutoverState='blocked'}
  }
}
