// Keep the backup/help scenario fail-closed after the first command failure.
// The shared transport owns request correlation, deadlines and socket events.
// Only the disposable browser owner may perform physical cleanup.
import {connectPilotCdp} from './pilot-cdp.mjs';

export async function connectBackupHelpCdp(socket,options={openTimeoutMs:5000,commandTimeoutMs:12000}){
  const transport=await connectPilotCdp(socket,options);
  let firstFailure;
  return {
    listeners:transport.listeners,
    async request(method,params={}){
      if(firstFailure)throw firstFailure;
      try{return await transport.request(method,params);}
      catch(error){firstFailure??=error;throw firstFailure;}
    },
  };
}
