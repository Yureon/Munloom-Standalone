// Public deployment identifiers; never put client secrets here.
const ids=Object.freeze({google:__GOOGLE_ID__,onedrive:__MICROSOFT_ID__});
export function cloudClientId(kind){const id=ids[kind];if(!id)throw Error('This deployment has not configured '+(kind==='google'?'Google Drive':'OneDrive')+' sign-in. Contact the site publisher.');return id;}
