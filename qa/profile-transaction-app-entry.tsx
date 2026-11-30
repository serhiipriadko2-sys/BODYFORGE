// Only imported by the owned Chrome source QA. Never a production entry.
import React from 'react';
import ReactDOM from 'react-dom/client';
import { TransactionalAppCandidate } from '../src/components/TransactionalAppCandidate';
import type { ExperimentalProfileStore } from '../src/lib/profileTransactionStore';
import { createPartitionedProfileStore, createPackedProfileStore } from '../src/lib/profilePartitionStore';
import '../src/fonts.css';
import '../src/index.css';
import '../src/forge.css';
import '../src/world.css';
import '../src/premium.css';
import '../src/appearance.css';
import '../src/pulseArmory.css';
import '../src/neonPulseV2.css';

export function mountTransactionalApp(store:ExperimentalProfileStore,destinationNamespace?:string,packedDestination=false){
  const node=document.createElement('div');node.id='root';document.body.appendChild(node);
  const root=ReactDOM.createRoot(node);
  const destination=destinationNamespace?()=>packedDestination?createPackedProfileStore(indexedDB,destinationNamespace):createPartitionedProfileStore(indexedDB,destinationNamespace):undefined;
  root.render(<React.StrictMode><TransactionalAppCandidate store={store} restoreDestination={destination}/></React.StrictMode>);
  return ()=>{root.unmount();node.remove()};
}
