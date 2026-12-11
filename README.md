# SAWT Desk — Mac edition

SAWT Desk 1.4 is an offline browser app for preparing a Summary Alphalist of Withholding Taxes (SAWT) from BIR Form 2307 certificate lines, with a companion local .DAT preflight validator and read-only previews of the input file and validation report. The app remains scoped to SAWT because that is the workflow selected for this build. It does not create 1604-C/E/F, QAP, or MAP files.

## Open on a Mac

1. Open index.html in Safari or another current Mac browser.
2. Enter the taxpayer claiming the credit, return form, return period, and RDO.
3. Add one line for each withholding agent and ATC/rate line shown on the 2307 certificates, or import the app's CSV template.
4. Run the local checks and create the .DAT file.
5. Open validator.html and run the local preflight on the .DAT file.
6. Validate the file with the BIR Alphalist Validation module before filing.

The app is plain HTML, CSS, and JavaScript. It has no server and makes no network requests. Open the file directly; no installer or command line is required.

The ATC catalogue files, `atc-catalog.js` and `atc-catalog.json`, are stored in the same folder as `index.html` and `validator.html`. Keep them together when moving or copying the app folder.

## What it does

The app stores a filing profile and 2307 lines in this browser, looks up ATCs from the supplied v7.4 installer catalogue, totals entered income payments and tax withheld, and exports a SAWT .DAT file. Rows with the same withholding-agent TIN, branch, name, ATC, and rate are grouped in the DAT output, matching the grouping pattern observed in the supplied v7.4 writer. Certificate number, certificate period, and nature of income remain available in the CSV and JSON backups for review.

Tax rates and amounts are entered from the source certificate. SAWT Desk does not calculate withholding tax, OCR certificates, submit returns, send email, or run BIR's validation program. The main app has pre-export checks, and the companion validator checks the generated .DAT structure; a passing local check is not proof that BIR will accept the file.

## Output convention

The generated file uses the header/detail/control record pattern observed in the attached v7.4 data-entry executable:

- Header: HSAWT,H<form code>,...
- Detail: DSAWT,D<form code>,...
- Control: CSAWT,C<form code>,claimant TIN, branch, return period, income total, tax-withheld total.

The filename is <taxpayer TIN><branch code><MMYYYY><form code>.DAT. A detail line's nature-of-income field is left blank, as the supplied v7.4 writer does. The separate CSV/project backup retains the nature-of-income note entered in the app. The form list follows the forms identified in RMC No. 15-2025 Annex A; 1700Q and 2550Q are not offered.

## Local DAT validator

Open validator.html from the same folder and choose a SAWT .DAT file or drop it into the page. The validator reads the file in the browser, checks record order and columns, form and period consistency, TIN and branch formats, name characters and lengths, ATC shape, amounts, sequence values, and control totals. **View DAT contents** opens a read-only preview of the selected file, and **View report** opens the same text available from **Download report**. Use the Hide buttons to collapse either preview. Both previews are scrollable and selectable. The selected file is not uploaded or saved by this tool.

The local checks use the SAWT fields and allowed forms in BIR RMC No. 15-2025 Annex A, and validation conditions visible in the v7.4 SAWT validation form extracted from the supplied installer. The Windows program was not run. Static inspection shows differences between the published Annex and the v7.4 routine: Annex A specifies four-character branch codes, while the visible routine checks three; its control table's labels also differ from the routine's control-total positions. SAWT Desk follows the published four-character branch width and the routine's control-total positions, matching the existing writer. This mismatch is unresolved, so the local validator cannot establish BIR acceptance.

Run BIR's own Windows validation module before filing and follow the current eSubmission instructions. A clean local report means only that these local checks found no issues; it does not certify a DAT file.

## ATC reference

The catalogue contains 477 unique codes assembled from the 549 rows in the supplied installer, plus known additions identified in BIR advisories dated March 14, June 23, and November 18, 2025. Its base descriptions and rates reflect the supplied installer. Rates in the data-entry form are never prefilled from the catalogue: use the rate printed on the certificate and check the latest BIR patch.

## Data storage

Entries autosave to this browser's localStorage profile on this Mac. SAWT Desk does not encrypt browser storage. CSV and JSON backups are also unencrypted and contain taxpayer and withholding-agent details, so keep them in an appropriately private location. Use Download backup before clearing the workspace or moving to another Mac/browser profile.

## Limitations

- The app is limited to SAWT; other modules from the Windows installer are not implemented.
- It requires manual entry or a CSV that uses the provided template. It does not read 2307 PDFs or images.
- It has not been certified by the BIR, and no Mac-generated file has been run through the official Windows validator.
- The user-supplied installer was inspected statically and not executed. Its ATC base data may need a newer BIR patch; the app warns about unknown codes but cannot know every current ATC rule.

## References

- [BIR Revenue Memorandum Circular No. 15-2025](https://bir-cdn.bir.gov.ph/BIR/pdf/RMC%20No.%2015-2025.pdf) announces Alphalist Data Entry and Validation Module v7.4 and points to Annexes A and B for file structures and naming.
- [BIR RMC No. 15-2025 Annex A](https://bir-cdn.bir.gov.ph/BIR/pdf/RMC%20No.%2015-2025%20Annex%20A.pdf) publishes the SAWT record fields and supported forms used by the local preflight.
- [BIR Tax Advisory, March 14, 2025](https://bir-cdn.bir.gov.ph/BIR/pdf/Tax%20Advisory%2003-27-25.pdf) announces the WC810 code and other v7.4 updates.
- [BIR Tax Advisory, June 23, 2025](https://bir-cdn.bir.gov.ph/BIR/pdf/Tax%20Advisory%20dtd%20June%2023%2C%202025%20re%20Updated%20Software%20Patch%20for%20Alphalist%20Module%20v%207.4.pdf) announces another v7.4 software patch.
- [BIR Tax Advisory, November 18, 2025](https://bir-cdn.bir.gov.ph/BIR/pdf/Tax%20Advisory%20re%20Updated%20Software%20Patch%20of%20the%20newly%20created%20ATCs%20for%20Alphalist%20Data%20Entry%20v%207.4.pdf) announces six ATCs for top withholding agents.
- [BIR Downloadables](https://www.bir.gov.ph/Downloadables) is the current source for BIR software, job aids, and patches.
