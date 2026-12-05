// Public deployment identifiers; never put client secrets here.
const ids=Object.freeze({google:__GOOGLE_ID__,onedrive:__MICROSOFT_ID__});
const picker=Object.freeze({apiKey:__GOOGLE_API_KEY__,projectNumber:__GOOGLE_PROJECT_NUMBER__});
export function googlePickerConfig(){if(!picker.apiKey||!picker.projectNumber)throw Error('Google Picker is not configured by the site publisher');return picker;}
export function cloudClientId(kind){const id=ids[kind];if(!id)throw Error('This deployment has not configured '+(kind==='google'?'Google Drive':'OneDrive')+' sign-in. Contact the site publisher.');return id;}
