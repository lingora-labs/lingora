import fs from 'node:fs'
export function readWav(file){
 const b=fs.readFileSync(file);let o=12,fmt,data
 while(o<b.length-8){const id=b.toString('ascii',o,o+4),n=b.readUInt32LE(o+4);if(id==='fmt ')fmt={ch:b.readUInt16LE(o+10),rate:b.readUInt32LE(o+12),bits:b.readUInt16LE(o+22)};if(id==='data')data=b.subarray(o+8,o+8+n);o+=8+n+(n&1)}
 if(!fmt||!data||fmt.bits!==16)throw Error('16-bit PCM wav required: '+file)
 const frames=data.length/2/fmt.ch,out=new Float32Array(frames)
 for(let i=0;i<frames;i++){let s=0;for(let c=0;c<fmt.ch;c++)s+=data.readInt16LE((i*fmt.ch+c)*2);out[i]=s/fmt.ch/32768}
 if(fmt.rate!==48000)throw Error('48 kHz wav expected (capture context rate): '+file)
 return out
}
export function writeWav(file,chunks,rate){
 const pcm=Buffer.concat(chunks),h=Buffer.alloc(44)
 h.write('RIFF',0);h.writeUInt32LE(36+pcm.length,4);h.write('WAVEfmt ',8);h.writeUInt32LE(16,16);h.writeUInt16LE(1,20);h.writeUInt16LE(1,22);h.writeUInt32LE(rate,24);h.writeUInt32LE(rate*2,28);h.writeUInt16LE(2,32);h.writeUInt16LE(16,34);h.write('data',36);h.writeUInt32LE(pcm.length,40)
 fs.writeFileSync(file,Buffer.concat([h,pcm]))
}
