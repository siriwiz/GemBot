import {writeFile} from 'node:fs/promises';
import sharp from 'sharp';
import {PRISM_SHAPES, adjustHex, defaultPrismAvatar as config} from '../lib/prism-avatar.mjs';
const shape=PRISM_SHAPES.find(item=>item.id===config.shape),{x,y}=shape.eyeCenter;
const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 140 140"><defs><clipPath id="gem"><path d="${shape.silhouette}"/></clipPath></defs><g clip-path="url(#gem)">${shape.facets.map(f=>`<path d="${f.d}" fill="${adjustHex(config.primary,f.tone)}"/>`).join('')}</g><g fill="${config.eyes}">${[-12,12].map(dx=>`<rect x="${x+dx-3.4}" y="${y-8}" width="6.8" height="16" rx="3.4"/>`).join('')}</g></svg>`;
const iconSvg=svg.replace('<defs>', '<rect x="2" y="2" width="136" height="136" rx="29" fill="#ffffff"/><defs>');
const render=size=>sharp(Buffer.from(iconSvg)).resize(size,size).png().toBuffer();
await writeFile('public/gembot-icon.svg',iconSvg);
await writeFile('public/gembot-mascot.svg',svg);
const png=await render(1024);await Promise.all(['public/gembot-icon.png','public/prism.png'].map(file=>writeFile(file,png)));
const favicon=await render(256);await Promise.all(['app/icon.png','public/favicon.png'].map(file=>writeFile(file,favicon)));await writeFile('public/apple-touch-icon.png',await render(180));
const sizes=[16,24,32,48,64,128,256],images=await Promise.all(sizes.map(render)),header=Buffer.alloc(6+16*sizes.length);header.writeUInt16LE(1,2);header.writeUInt16LE(sizes.length,4);let offset=header.length;
for(let i=0;i<sizes.length;i++){const entry=6+i*16;header[entry]=header[entry+1]=sizes[i]===256?0:sizes[i];header.writeUInt16LE(1,entry+4);header.writeUInt16LE(32,entry+6);header.writeUInt32LE(images[i].length,entry+8);header.writeUInt32LE(offset,entry+12);offset+=images[i].length;}
const ico=Buffer.concat([header,...images]);await Promise.all(['desktop/prism.ico','public/favicon.ico'].map(file=>writeFile(file,ico)));
console.log(JSON.stringify({color:config.primary,shape:shape.id,iconBackground:'#ffffff',mascotBackground:'transparent',icoSizes:sizes,outputs:9}));
