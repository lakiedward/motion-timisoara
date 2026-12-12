let armed = 0

export function armLeaveGuard(): () => void {
  armed += 1
  let released = false
  return () => {
    if (released) return
    released = true
    armed -= 1
  }
}

export function leaveGuardArmed(): boolean {
  return armed > 0
}
