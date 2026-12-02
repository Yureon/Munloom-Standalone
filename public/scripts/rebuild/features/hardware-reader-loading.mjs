// Keep held activation/navigation inputs out of a reader that is being replaced.
// A counter also covers overlapping opens and the initial lazy module import.
export async function withReaderHardwareBlocked(app,operation){
  const depth=app.state.hardwareReaderOpening||0;
  app.state.hardwareReaderOpening=depth+1;
  if(!depth)app.hardwareInput?.reconcile?.();
  try{return await operation();}
  finally{
    app.state.hardwareReaderOpening=Math.max(0,(app.state.hardwareReaderOpening||0)-1);
    if(!app.state.hardwareReaderOpening)app.hardwareInput?.reconcile?.();
  }
}
