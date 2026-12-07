// Public deployment identifiers; never put client secrets here.
const ids=Object.freeze({google:__GOOGLE_ID__,onedrive:__MICROSOFT_ID__,dropbox:__DROPBOX_ID__});
const picker=Object.freeze({apiKey:__GOOGLE_API_KEY__,projectNumber:__GOOGLE_PROJECT_NUMBER__});
export function googlePickerConfig(){if(!picker.apiKey||!picker.projectNumber)throw Error('Google Picker is not configured by the site publisher');if(!/^[A-Za-z0-9_-]{20,128}$/.test(picker.apiKey)||!/^\d{1,24}$/.test(picker.projectNumber))throw Error('Invalid deployed Google Picker configuration');return picker;}
export function cloudClientId(kind){const id=ids[kind];if(!id)throw Error('This deployment has not configured '+(kind==='google'?'Google Drive':kind==='dropbox'?'Dropbox':'OneDrive')+' sign-in. Contact the site publisher.');return id;}
