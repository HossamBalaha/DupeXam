# Disclaimer

DupeXam is provided "as is", without warranty of any kind, express or implied, including but not limited to the warranties of merchantability, fitness for a particular purpose, and noninfringement. In no event shall the authors or copyright holders be liable for any claim, damages, or other liability, whether in an action of contract, tort, or otherwise, arising from, out of, or in connection with the software or the use or other dealings in the software.

## File operations

DupeXam moves, trashes, and permanently deletes files in folders you explicitly grant through your browser's permission prompts. Batch file operations are inherently risky: an interrupted operation, a revoked permission mid-run, or an unexpected browser crash can leave an operation partially complete. The move disposition writes a `.recovery` manifest precisely so such situations are recoverable, but the trash and delete dispositions are explicitly not recoverable, and the interface says so before you confirm them. Always keep your own backups of data you cannot afford to lose; treat DupeXam as an assistant, not as a backup strategy.

## Platform limits

The File System Access API cannot restore a file's original modification timestamp after a move; the recovery manifest records the timestamp for your records, and the restore wizard states this limitation. Browser storage is not durable storage: clearing site data clears settings, sessions, and the operation history. Files themselves, of course, live on your disk and are untouched by browser storage changes.

## AI-generated code

This application was produced with AI assistance under human direction, and it ships with a verification report describing what was machine-verified and what remains for manual verification on real folder data. Review the code before running destructive dispositions on important data; the MIT license places the responsibility for that review on the user.

## Privacy

DupeXam performs no telemetry, no analytics, and no network requests of any kind. All scanning, hashing, and reporting run locally in your browser, and the content security policy blocks outbound connections. Your file names, sizes, hashes, and log files never leave your machine through DupeXam.
