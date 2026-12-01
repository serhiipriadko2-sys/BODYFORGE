import React from 'react';
import ReactDOM from 'react-dom/client';
import { TransactionalPilotRoot } from '../components/TransactionalPilotRoot';
import { browserPilotEnvironment, pilotAddressAllowed, PILOT_NAMESPACE } from '../lib/profilePilot';
import { createPackedProfileStore } from '../lib/profilePartitionStore';
import '../fonts.css';
import '../index.css';
import '../forge.css';
import '../world.css';
import '../premium.css';
import '../appearance.css';
import '../pulseArmory.css';
import '../neonPulseV2.css';

declare const __BODYFORGE_PILOT_BUILD__:boolean;
const compiled=typeof __BODYFORGE_PILOT_BUILD__!=='undefined'&&__BODYFORGE_PILOT_BUILD__===true&&import.meta.env.PROD;
const node=document.getElementById('root');
if(node){
  if(!pilotAddressAllowed(compiled,globalThis.isSecureContext===true,location.href)){
    node.textContent='Изолированный контур доступен только в специальной локальной сборке.';
    node.dataset.pilotState='blocked';
  }else{
    try{
      const store=createPackedProfileStore(indexedDB,PILOT_NAMESPACE);
      const environment=()=>browserPilotEnvironment(compiled);
      ReactDOM.createRoot(node).render(<React.StrictMode><TransactionalPilotRoot store={store} environment={environment}/></React.StrictMode>);
    }catch{node.textContent='Не удалось открыть изолированный контур.';node.dataset.pilotState='blocked'}
  }
}
