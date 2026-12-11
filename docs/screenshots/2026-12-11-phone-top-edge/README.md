# 2026-12-11: the phone's top bar, clear of the status-bar blur

`before-after-run-bar.jpg`: the phone cockpit held upright, in an emulated iPhone 15 Pro (Chromium, not a real
phone). Chromium has no status bar, so the iPhone's 62 pt top inset is put in by hand. The red line is the bottom of
the status bar's inset. The amber line is about where iOS's blur under the status bar fades out in a home-screen
web app (read off Chase's screenshot: the top row soft, the row under it sharp).

- Left, before: the run bar starts just under the inset, so "OFFLINE" and the top of Start are in the blur.
- Right, after: the bar starts below the amber line. The band above it is plain bar colour.
