# Service dog — demo

A browser demo of **Service dog**, an order and service-report system for a company that services
medical devices: order intake, assigning jobs to technicians, service reports, a device registry with
safety-inspection deadlines, spare-parts stock and a manager console.

**Live demo: https://hodikjiri.github.io/service-dog-demo/**

The demo is a frozen copy of the real application (version 4.11.0) with everything company-specific
replaced: the supplier *Medoryx s.r.o.*, its customers, people, devices and orders are fictional.

## How it was built

Service dog is **vibe-coded**: the code was written by an AI coding agent (Claude Code), not by hand.
My part was everything around it: discussing the business process and the solution with the company's
management and technicians, turning that into requirements, deciding how the application should work
and look, reviewing each version and testing it. The real application is currently being tested by the
company's technicians.

## What to try

Pick a role on the sign-in screen — each one sees a different application.

| Role | What it shows |
|---|---|
| Manager | Everything: dashboard, orders, registry, stock, settings and the Manager console (accounts, activity log, backup) |
| Office | Order intake: new orders, the inbox with orders read from e-mail, healthcare providers, stock |
| Technician | Own jobs only: work on a device, spare parts from stock, the printed service report |
| Viewer | Read-only access to everything |
| Admin | A Manager whose account cannot be removed by other managers |

A few paths worth a minute:

- **Inbox → Fetch mail**: each click delivers another prepared e-mail and turns it into a draft order.
- **Orders → an assigned order → sign in as Technician**: fill in the work, add a part from stock,
  complete the job and print the service report.
- **Inspection calendar**: devices whose next safety inspection is due, generated from completed jobs.
- **Manager console**: asks for the password again (it is shown on the sign-in screen and in the *Demo* panel).

The *Demo* button in the bottom-right corner explains what is simulated and resets the data.

## How the demo works

There is no back end. The original application talks to a Node.js server with a database; here the same
front end runs unchanged against a **fake server inside the browser**:

- `window.fetch` is wrapped: requests to `/api/…` are handled locally and answered with ordinary
  `Response` objects (status codes, JSON, error messages), so the front end cannot tell the difference.
- A small Express-style router dispatches the requests to the same business logic as the real server:
  order validation, role permissions, order numbering, billed hours, inspection deadlines, stock movements,
  serial-number conflicts.
- Data live in memory and are saved to `localStorage`. Nothing leaves your browser; *Reset demo data*
  restores the starting state.
- The starting data (about a year of activity) were produced by replaying a scenario through the fake
  server, so every record went through the real application logic. On first load all dates are shifted
  to today, which keeps the demo looking current.

Simulated on purpose: e-mails are not sent (they only appear in the list of sent messages), incoming mail
comes from a prepared queue, and files are read only from the prepared samples.

## Technology

Plain HTML, CSS and JavaScript — no framework, no build step, no dependencies. Light and dark theme,
responsive layout, print styles for the service report.

```
index.html, styl.css, demo.css
js/            the application front end (as in the real application, translated to English)
js/demo/       the fake server, the starting data and the demo-only interface elements
```

Identifiers in the code are Czech (the application was written for Czech users); comments and all
texts are English.

## Running locally

Open `index.html` in a browser, or serve the folder with any static web server.

## Author

Jiří Hodík — [LinkedIn](https://www.linkedin.com/in/jiri-hodik)

## Licence

© 2026 Jiří Hodík. All rights reserved. The source code is published so that it can be read as a
portfolio piece; it is not licensed for reuse.
