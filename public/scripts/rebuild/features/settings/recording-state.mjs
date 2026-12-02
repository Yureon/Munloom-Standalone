// Only the editor that owns capture may release the shared input pause.
// Handoffs between editors keep the pause in place without restarting polling.
export function setHardwareRecording(app,owner,active){
  const state=app.state;
  if(!active && state.hardwareRecordingOwner!==owner)return;
  const before=!!state.hardwareRecording;
  state.hardwareRecordingOwner=active?owner:'';
  state.hardwareRecording=!!active;
  if(before!==!!active)app.hardwareInput?.reconcile?.();
}
