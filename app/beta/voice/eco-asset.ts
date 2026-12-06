// Only an installed, integrity-checked original Sarah asset can enter the renderer.
export async function loadSarahAsset(signal:AbortSignal,fetchImpl:typeof fetch=fetch){
  const response=await fetchImpl('/avatars/sarah-eco.json',{signal,cache:'no-store'})
  if(!response.ok)throw Error('Sarah audiovisual no está disponible en este momento.')
  const manifest=await response.json() as {version?:unknown;sha256?:unknown;asset?:unknown}
  if(manifest.version!=='3.00'||typeof manifest.sha256!=='string'||!/^[a-f0-9]{64}$/.test(manifest.sha256)||
    manifest.asset!==`/avatars/sarah-eco-${manifest.sha256}.p`)throw Error('No se pudo verificar el activo de Sarah.')
  const file=await fetchImpl(manifest.asset as string,{signal,cache:'force-cache'})
  if(!file.ok)throw Error('No se pudo cargar a Sarah. Inténtalo más tarde.')
  const bytes=await file.arrayBuffer()
  if(bytes.byteLength<1024||bytes.byteLength>40*1024*1024)throw Error('El activo de Sarah no es válido.')
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('')
  if(digest!==manifest.sha256)throw Error('No se pudo verificar el activo de Sarah.')
  const sceneResponse=await fetchImpl('/avatars/sarah-eco-scene.bin',{signal,cache:'force-cache'})
  if(!sceneResponse.ok)throw Error('No se pudo preparar el escenario de Sarah.')
  const sceneBytes=await sceneResponse.arrayBuffer()
  if(sceneBytes.byteLength<12||sceneBytes.byteLength>1024*1024)throw Error('El escenario de Sarah no es válido.')
  return {bytes,sceneBytes,version:manifest.version}
}
