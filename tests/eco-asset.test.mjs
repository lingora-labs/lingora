import assert from 'node:assert/strict'
import fs from 'node:fs'
import {createHash,webcrypto} from 'node:crypto'
import {load} from './_ts-loader.mjs'
if(!globalThis.crypto)globalThis.crypto=webcrypto
const {loadSarahAsset}=load('app/beta/voice/eco-asset.ts')
const manifest=JSON.parse(fs.readFileSync(new URL('../public/avatars/sarah-eco.json',import.meta.url)))
const original=fs.readFileSync(new URL('../public'+manifest.asset,import.meta.url))
const scene=fs.readFileSync(new URL('../public/avatars/sarah-eco-scene.bin',import.meta.url))
assert.equal(original.subarray(0,4).toString(),'FTAR');assert.equal(original.readUInt32LE(4),3)
assert.equal(createHash('sha256').update(original).digest('hex'),manifest.sha256)
let calls=[]
const ctl=new AbortController()
const fetchImpl=async(url,options)=>{
 calls.push({url,options})
 return url==='/avatars/sarah-eco.json'?Response.json(manifest):new Response(url===manifest.asset?original:scene)
}
const loaded=await loadSarahAsset(ctl.signal,fetchImpl)
assert.equal(loaded.bytes.byteLength,original.length);assert.equal(loaded.sceneBytes.byteLength,scene.length)
assert.equal(loaded.version,'3.00');assert.equal(calls.length,3)
assert.ok(calls.every(c=>c.options.signal===ctl.signal&&c.url.startsWith('/avatars/')))
await assert.rejects(loadSarahAsset(ctl.signal,async()=>new Response('',{status:404})),/no está disponible/)
await assert.rejects(loadSarahAsset(ctl.signal,async()=>Response.json({...manifest,asset:'https://other.test/face.p'})),/verificar/)
await assert.rejects(loadSarahAsset(ctl.signal,async url=>url.endsWith('.json')?Response.json(manifest):new Response(new Uint8Array(1024))),/verificar/)
console.log('PASS ECO installed Sarah: actual V3 asset, SHA-256, same-origin paths, cancellation and tamper rejection')
