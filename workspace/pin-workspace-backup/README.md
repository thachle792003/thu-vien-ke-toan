# PIN WORKSPACE BACKUP (prototype)

## Purpose
Standalone, read-only browser utility for exporting same-origin Local Storage, current-tab Session Storage, and existing IndexedDB databases before PIN WORKSPACE migration.

## Instructions
1. This prototype is on a feature branch and is not deployed to GitHub Pages yet. After review and merge, open `https://thachle792003.github.io/thu-vien-ke-toan/workspace/pin-workspace-backup/` directly.
2. Do not launch it through the FinHub tool launcher or `session.html`. The current session manager clears tool storage when starting a tool session.
3. Keep the page on the same origin as FinHub. A local copy, github.com page, or another hostname cannot read FinHub origin browser storage.
4. Click **Quét dữ liệu**, export Storage JSON, then export every IndexedDB database individually. Store the files in a secure local folder and keep a second offline copy.
5. By default, values of Storage keys whose names look like credentials are redacted. Only include them if a complete credential backup is essential and the output can be stored securely.

## Scope and limitations
- Read-only: does not write to, clear, migrate, or delete browser storage.
- Reads Local Storage for the current origin and Session Storage for the backup tab only.
- Enumerates IndexedDB with `indexedDB.databases()` and reads object stores through `readonly` transactions. If enumeration is unsupported, it skips IndexedDB rather than guessing database names and risking creation of empty databases.
- Blob/File values are embedded as Base64. Large databases can require substantial browser memory and create large JSON files; export databases individually.
- Each export contains record counts and a SHA-256 checksum of its payload.
- Does not restore backups, access Chrome Extension storage, access other browser profiles, or upload files to Google Sheets/Drive.
- This export is not proof that every application's external data source has been backed up. Keep originals until a separate restore utility has been tested.

## Security
Backups may contain accounting records, employee information, invoices, tokens, or other sensitive data. Do not upload backup files to GitHub, public cloud folders, or send them in chat. The utility performs no network calls for data transfer.
