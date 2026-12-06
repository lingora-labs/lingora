// Engineering installation step; never exposed in the student's interface.
import fs from 'node:fs/promises'
import path from 'node:path'
import {createHash} from 'node:crypto'
const source=process.argv[2]
if(!source)throw Error('Pass the original Sarah V3 .p downloaded from Flexatar Studio.')
const bytes=await fs.readFile(source)
if(bytes.subarray(0,4).toString()!=='FTAR'||bytes.readUInt32LE(4)!==3)throw Error('Original Flexatar V3 pack required')
if(bytes.length<1024||bytes.length>40*1024*1024)throw Error('Unexpected avatar size')
const sha256=createHash('sha256').update(bytes).digest('hex')
const root=path.resolve('public/avatars');await fs.mkdir(root,{recursive:true})
const name=`sarah-eco-${sha256}.p`
await fs.writeFile(path.join(root,name),bytes)
await fs.writeFile(path.join(root,'sarah-eco.json'),JSON.stringify({version:'3.00',sha256,asset:'/avatars/'+name})+'\n')
console.log(JSON.stringify({sha256,bytes:bytes.length,asset:'/avatars/'+name}))
