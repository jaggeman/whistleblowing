# Kodens ursprung / Code origin

Delar av `core.js` kommer från Paygaps `functions/whistleblowing.js` vid revision
`10756533d11414f54ecc4fa97c297052294317c3`. Det gäller validering,
rapporttyper, statusvärden, datumfunktioner och scrypt för åtkomstkoder.
Stödet för äldre klartextkoder har tagits bort. Server, lagring och gränssnitt är nya.
Ingen migrering av befintliga ärenden ingår.

Parts of `core.js` were adapted from the file and revision above, including
validation, report types, status values, date calculations and scrypt access
code hashing. Support for legacy plaintext codes was removed. The server,
storage and interface are new. No case migration tool is included.
