// QA only: use material readiness, never an arbitrary settle delay or a target draw count.
export function isCompleteAthleteScene(doc=globalThis.document) {
  const c=doc?.querySelector('#onboarding canvas'),s=c?.closest('[data-avatar-source]');
  if(!s||!c)return false;
  const d=c.dataset;
  return s.dataset.avatarSource==='cc0'&&s.dataset.avatarAsset==='athlete'&&s.dataset.avatarRevision==='detail-v2'&&
    s.dataset.skinMap==='ready'&&s.dataset.detailMaps==='3'&&d.groomGeometry==='strands'&&d.fabricMaps==='2'&&
    d.ocularDetail==='fitted-pbr'&&d.trainerDetail==='fitted-geometry'&&d.studioIbl==='measured-hdr'&&
    d.browDetail==='fitted-strands'&&d.scanDetail==='scan-microrelief'&&
    (d.dermalRegions!=='regional-v3'||d.lipResponse==='microgrooves-v1')&&d.renderLoop==='on-demand';
}
export const completeAthleteSceneExpression='('+isCompleteAthleteScene.toString()+')()';
export async function awaitCompleteAthleteScene(until,js,label) {
  await until(completeAthleteSceneExpression,label,35000);
  await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))',true);
  if(!await js(completeAthleteSceneExpression))throw Error('Equivalent scene changed before GPU sample');
}
