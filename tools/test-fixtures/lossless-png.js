'use strict';
const zlib=require('node:zlib'),{chunk}=require('../../server/services/png-lossless-optimizer');
function png(width,height){
  const rows=Buffer.alloc(height*(width*4+1));
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=y*(width*4+1)+1+x*4;rows[i]=x%256;rows[i+1]=y%256;rows[i+2]=(x^y)%256;rows[i+3]=(x+y)%256;
  }
  const header=Buffer.alloc(13);header.writeUInt32BE(width);header.writeUInt32BE(height,4);header[8]=8;header[9]=6;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',zlib.deflateSync(rows,{level:0})),chunk('IEND',Buffer.alloc(0))]);
}
module.exports={png};
