// Keep credential syntax and browser request isolation consistent across the
// read, backup, split-backup and encrypted upload journal adapters.
export const cloudRequestOptions=Object.freeze({mode:'cors',credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer'});
export const validCloudId=value=>typeof value==='string'&&value!=='.'&&value!=='..'&&/^[A-Za-z0-9_!.\-]{1,512}$(?![\s\S])/.test(value);
export const validCloudToken=value=>typeof value==='string'&&value.length<=8192&&/^[A-Za-z0-9._~+/-]+=*$(?![\s\S])/.test(value);
