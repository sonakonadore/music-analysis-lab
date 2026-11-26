import AppKit
import Darwin

signal(SIGPIPE, SIG_IGN)
let app = NSApplication.shared
app.setActivationPolicy(.regular)
let desktop = Desktop()
app.delegate = desktop
app.run()
