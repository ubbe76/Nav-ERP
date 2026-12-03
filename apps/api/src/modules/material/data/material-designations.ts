import type { MaterialDesignation } from "@navet/shared";

// Andra beteckningar (2026-12-03): Nav's starting set of the FreeCAD
// materials' names in other countries' standards, keyed by the card's file
// under FreeCAD's Standard/ (FreecadMaterialRecord.file). Hämta från FreeCAD
// writes the list until a user changes it (edited_fields "designations"),
// and Återställ till FreeCAD writes it back.
//
// This is Nav's own table, not FreeCAD's — the cards carry no alternative
// names. Compiled by hand from public cross-reference tables (standards
// bodies, national steel and aluminium associations, producers' and
// distributors' tables, materials databases); a pair is here only when two
// independent sources give it for the card's material number. The sources
// per pair are kept outside the repository. Cross-references are often only
// comparable (jämförbar), not identical — the manual says so, and the
// material's certificate decides.
//
// Standards: AISI (US steel grades), UNS, SS (Swedish standard, the four
// digits of SS 14 xx xx), DIN (the German name before EN), EN (the current
// EN name where FreeCAD's is old or misspelt, EN AW-… for aluminium, EN
// CW… for copper), AA (Aluminum Association), ASTM.
export const FREECAD_MATERIAL_DESIGNATIONS: Readonly<Record<string, readonly MaterialDesignation[]>> = {
  // AlMg3F24
  "Metal/Aluminum/AlMg3F24.FCMat": [{ standard: "EN", designation: "AW-5754" }, { standard: "AA", designation: "5754" }, { standard: "UNS", designation: "A95754" }, { standard: "SS", designation: "4125" }],
  // AlMgSi1F31
  "Metal/Aluminum/AlMgSi1F31.FCMat": [{ standard: "EN", designation: "AW-6082" }, { standard: "AA", designation: "6082" }, { standard: "UNS", designation: "A96082" }, { standard: "SS", designation: "4212" }],
  // AlZn4,5Mg1F35
  "Metal/Aluminum/AlZn4-5Mg1F35.FCMat": [{ standard: "EN", designation: "AW-7020" }, { standard: "AA", designation: "7020" }, { standard: "UNS", designation: "A97020" }, { standard: "SS", designation: "4425" }],
  // Aluminum 6061-T6
  "Metal/Aluminum/Aluminum-6061-T6.FCMat": [{ standard: "AA", designation: "6061" }, { standard: "EN", designation: "AW-6061" }, { standard: "DIN", designation: "3.3211" }],
  // Aluminum 7075-T6
  "Metal/Aluminum/Aluminum-7075-T6.FCMat": [{ standard: "AA", designation: "7075" }, { standard: "EN", designation: "AW-7075" }, { standard: "DIN", designation: "3.4365" }],
  // Copper-102
  "Metal/Copper/Copper-102.FCMat": [{ standard: "UNS", designation: "C10200" }, { standard: "EN", designation: "CW008A" }],
  // Copper-122a
  "Metal/Copper/Copper-122a.FCMat": [{ standard: "UNS", designation: "C12200" }, { standard: "EN", designation: "CW024A" }],
  // Copper-122b
  "Metal/Copper/Copper-122b.FCMat": [{ standard: "UNS", designation: "C12200" }, { standard: "EN", designation: "CW024A" }],
  // Copper-150
  "Metal/Copper/Copper-150.FCMat": [{ standard: "UNS", designation: "C15000" }, { standard: "EN", designation: "CW120C" }],
  // Copper-220
  "Metal/Copper/Copper-220.FCMat": [{ standard: "UNS", designation: "C22000" }, { standard: "EN", designation: "CW501L" }],
  // Copper-230
  "Metal/Copper/Copper-230.FCMat": [{ standard: "UNS", designation: "C23000" }, { standard: "EN", designation: "CW502L" }],
  // Copper-443
  "Metal/Copper/Copper-443.FCMat": [{ standard: "UNS", designation: "C44300" }],
  // Copper-464
  "Metal/Copper/Copper-464.FCMat": [{ standard: "UNS", designation: "C46400" }],
  // Copper-510
  "Metal/Copper/Copper-510.FCMat": [{ standard: "UNS", designation: "C51000" }, { standard: "EN", designation: "CW451K" }],
  // Copper-614
  "Metal/Copper/Copper-614.FCMat": [{ standard: "UNS", designation: "C61400" }],
  // Copper-647
  "Metal/Copper/Copper-647.FCMat": [{ standard: "UNS", designation: "C64700" }],
  // Copper-655
  "Metal/Copper/Copper-655.FCMat": [{ standard: "UNS", designation: "C65500" }],
  // Copper-706
  "Metal/Copper/Copper-706.FCMat": [{ standard: "UNS", designation: "C70600" }, { standard: "EN", designation: "CW352H" }],
  // Copper-715
  "Metal/Copper/Copper-715.FCMat": [{ standard: "UNS", designation: "C71500" }, { standard: "EN", designation: "CW354H" }],
  // 17CrNiMo6
  "Metal/Steel/Steel-17CrNiMo6.FCMat": [{ standard: "EN", designation: "18CrNiMo7-6" }],
  // 1C22
  "Metal/Steel/Steel-1C22.FCMat": [{ standard: "EN", designation: "C22" }, { standard: "AISI", designation: "1020" }, { standard: "UNS", designation: "G10200" }, { standard: "SS", designation: "1450" }],
  // 1C35
  "Metal/Steel/Steel-1C35.FCMat": [{ standard: "EN", designation: "C35" }, { standard: "AISI", designation: "1035" }, { standard: "UNS", designation: "G10350" }, { standard: "SS", designation: "1550" }],
  // 1C45
  "Metal/Steel/Steel-1C45.FCMat": [{ standard: "EN", designation: "C45" }, { standard: "AISI", designation: "1045" }, { standard: "UNS", designation: "G10450" }, { standard: "SS", designation: "1650" }],
  // 1C60
  "Metal/Steel/Steel-1C60.FCMat": [{ standard: "EN", designation: "C60" }, { standard: "AISI", designation: "1060" }, { standard: "UNS", designation: "G10600" }],
  // 20NiCrMo2
  "Metal/Steel/Steel-20NiCrMo2.FCMat": [{ standard: "EN", designation: "20NiCrMo2-2" }, { standard: "DIN", designation: "21NiCrMo2" }, { standard: "AISI", designation: "8620" }, { standard: "UNS", designation: "G86200" }, { standard: "SS", designation: "2506" }],
  // 2C10
  "Metal/Steel/Steel-2C10.FCMat": [{ standard: "EN", designation: "C10E" }, { standard: "DIN", designation: "Ck10" }, { standard: "AISI", designation: "1010" }, { standard: "UNS", designation: "G10100" }],
  // 34CrNiMo6
  "Metal/Steel/Steel-34CrNiMo6.FCMat": [{ standard: "AISI", designation: "4340" }, { standard: "UNS", designation: "G43400" }, { standard: "SS", designation: "2541" }],
  // 36CrNiMo4
  "Metal/Steel/Steel-36CrNiMo4.FCMat": [{ standard: "AISI", designation: "9840" }, { standard: "UNS", designation: "G98400" }],
  // 3C15
  "Metal/Steel/Steel-3C15.FCMat": [{ standard: "EN", designation: "C15R" }, { standard: "DIN", designation: "Cm15" }],
  // 3C22
  "Metal/Steel/Steel-3C22.FCMat": [{ standard: "EN", designation: "C22R" }, { standard: "DIN", designation: "Cm22" }],
  // 3C35
  "Metal/Steel/Steel-3C35.FCMat": [{ standard: "EN", designation: "C35R" }, { standard: "DIN", designation: "Cm35" }, { standard: "AISI", designation: "1035" }, { standard: "UNS", designation: "G10350" }],
  // 3V45
  "Metal/Steel/Steel-3V45.FCMat": [{ standard: "EN", designation: "C45R" }, { standard: "DIN", designation: "Cm45" }, { standard: "AISI", designation: "1045" }, { standard: "UNS", designation: "G10450" }, { standard: "SS", designation: "1672" }],
  // C10
  "Metal/Steel/Steel-C10.FCMat": [{ standard: "AISI", designation: "1010" }, { standard: "UNS", designation: "G10100" }],
  // C15
  "Metal/Steel/Steel-C15.FCMat": [{ standard: "AISI", designation: "1015" }, { standard: "UNS", designation: "G10150" }],
  // C22E
  "Metal/Steel/Steel-C22E.FCMat": [{ standard: "DIN", designation: "Ck22" }, { standard: "AISI", designation: "1020" }, { standard: "UNS", designation: "G10200" }],
  // C25E
  "Metal/Steel/Steel-C25E.FCMat": [{ standard: "DIN", designation: "Ck25" }, { standard: "AISI", designation: "1025" }, { standard: "UNS", designation: "G10250" }],
  // C30E
  "Metal/Steel/Steel-C30E.FCMat": [{ standard: "DIN", designation: "Ck30" }],
  // C40E
  "Metal/Steel/Steel-C40E.FCMat": [{ standard: "DIN", designation: "Ck40" }, { standard: "AISI", designation: "1040" }, { standard: "UNS", designation: "G10400" }],
  // C50E
  "Metal/Steel/Steel-C50E.FCMat": [{ standard: "DIN", designation: "Ck50" }, { standard: "AISI", designation: "1050" }, { standard: "UNS", designation: "G10500" }],
  // C55E
  "Metal/Steel/Steel-C55E.FCMat": [{ standard: "DIN", designation: "Ck55" }, { standard: "AISI", designation: "1055" }, { standard: "UNS", designation: "G10550" }],
  // C60E
  "Metal/Steel/Steel-C60E.FCMat": [{ standard: "DIN", designation: "Ck60" }, { standard: "AISI", designation: "1060" }, { standard: "UNS", designation: "G10600" }],
  // E295
  "Metal/Steel/Steel-E295.FCMat": [{ standard: "DIN", designation: "St 50-2" }, { standard: "SS", designation: "1550" }],
  // E335
  "Metal/Steel/Steel-E335.FCMat": [{ standard: "DIN", designation: "St 60-2" }, { standard: "SS", designation: "1650" }],
  // E360
  "Metal/Steel/Steel-E360.FCMat": [{ standard: "DIN", designation: "St 70-2" }, { standard: "SS", designation: "1655" }],
  // EN-GJL-100
  "Metal/Steel/Steel-EN-GJL-100.FCMat": [{ standard: "DIN", designation: "GG-10" }, { standard: "ASTM", designation: "A48 Class 20" }],
  // EN-GJL-150
  "Metal/Steel/Steel-EN-GJL-150.FCMat": [{ standard: "DIN", designation: "GG-15" }, { standard: "ASTM", designation: "A48 Class 25" }],
  // EN-GJL-200
  "Metal/Steel/Steel-EN-GJL-200.FCMat": [{ standard: "DIN", designation: "GG-20" }, { standard: "SS", designation: "0120" }, { standard: "ASTM", designation: "A48 Class 30" }],
  // EN-GJL-250
  "Metal/Steel/Steel-EN-GJL-250.FCMat": [{ standard: "DIN", designation: "GG-25" }, { standard: "SS", designation: "0125" }, { standard: "ASTM", designation: "A48 Class 35" }],
  // EN-GJL-300
  "Metal/Steel/Steel-EN-GJL-300.FCMat": [{ standard: "DIN", designation: "GG-30" }, { standard: "ASTM", designation: "A48 Class 45" }],
  // EN-GJL-350
  "Metal/Steel/Steel-EN-GJL-350.FCMat": [{ standard: "DIN", designation: "GG-35" }, { standard: "ASTM", designation: "A48 Class 50" }],
  // EN-GJMB-350-10
  "Metal/Steel/Steel-EN-GJMB-350-10.FCMat": [{ standard: "DIN", designation: "GTS-35-10" }],
  // EN-GJMB-550-4
  "Metal/Steel/Steel-EN-GJMB-550-4.FCMat": [{ standard: "DIN", designation: "GTS-55-04" }],
  // EN-GJMB-650-2
  "Metal/Steel/Steel-EN-GJMB-650-2.FCMat": [{ standard: "DIN", designation: "GTS-65-02" }],
  // EN-GJMW-350-4
  "Metal/Steel/Steel-EN-GJMW-350-4.FCMat": [{ standard: "DIN", designation: "GTW-35-04" }],
  // EN-GJMW-360-12
  "Metal/Steel/Steel-EN-GJMW-360-12.FCMat": [{ standard: "DIN", designation: "GTW-S 38-12" }],
  // EN-GJMW-400-5
  "Metal/Steel/Steel-EN-GJMW-400-5.FCMat": [{ standard: "DIN", designation: "GTW-40-05" }],
  // EN-GJMW-450-7
  "Metal/Steel/Steel-EN-GJMW-450-7.FCMat": [{ standard: "DIN", designation: "GTW-45-07" }],
  // EN-GJS-400-15
  "Metal/Steel/Steel-EN-GJS-400-15.FCMat": [{ standard: "DIN", designation: "GGG-40" }, { standard: "ASTM", designation: "A536 60-40-18" }],
  // EN-GJS-500-7
  "Metal/Steel/Steel-EN-GJS-500-7.FCMat": [{ standard: "DIN", designation: "GGG-50" }, { standard: "SS", designation: "0727" }],
  // EN-GJS-600-3
  "Metal/Steel/Steel-EN-GJS-600-3.FCMat": [{ standard: "DIN", designation: "GGG-60" }],
  // EN-GJS-700-2
  "Metal/Steel/Steel-EN-GJS-700-2.FCMat": [{ standard: "DIN", designation: "GGG-70" }, { standard: "ASTM", designation: "A536 100-70-03" }],
  // EN-GJS-800-1
  "Metal/Steel/Steel-EN-GJS-800-1.FCMat": [{ standard: "EN", designation: "GJS-800-2" }, { standard: "DIN", designation: "GGG-80" }],
  // G16Mn5
  "Metal/Steel/Steel-G16Mn5.FCMat": [{ standard: "EN", designation: "G17Mn5" }, { standard: "DIN", designation: "GS-16Mn5" }],
  // G200
  "Metal/Steel/Steel-G200.FCMat": [{ standard: "EN", designation: "GE200" }, { standard: "DIN", designation: "GS-38" }],
  // G230
  "Metal/Steel/Steel-G230.FCMat": [{ standard: "EN", designation: "GE240" }, { standard: "DIN", designation: "GS-45" }],
  // G260
  "Metal/Steel/Steel-G260.FCMat": [{ standard: "DIN", designation: "GS-52" }],
  // G300
  "Metal/Steel/Steel-G300.FCMat": [{ standard: "EN", designation: "GE300" }, { standard: "DIN", designation: "GS-60" }],
  // G30Mn5
  "Metal/Steel/Steel-G30Mn5.FCMat": [{ standard: "EN", designation: "G28Mn6" }, { standard: "DIN", designation: "GS-30Mn5" }],
  // S185
  "Metal/Steel/Steel-S185.FCMat": [{ standard: "DIN", designation: "St 33" }],
  // S235JO
  "Metal/Steel/Steel-S235JO.FCMat": [{ standard: "EN", designation: "S235J0" }, { standard: "DIN", designation: "St 37-3 U" }],
  // S235JR
  "Metal/Steel/Steel-S235JR.FCMat": [{ standard: "DIN", designation: "St 37-2" }],
  // S235JRG1
  "Metal/Steel/Steel-S235JRG1.FCMat": [{ standard: "DIN", designation: "USt 37-2" }],
  // S260NC
  "Metal/Steel/Steel-S260NC.FCMat": [{ standard: "DIN", designation: "QStE 260 N" }],
  // S275JO
  "Metal/Steel/Steel-S275JO.FCMat": [{ standard: "EN", designation: "S275J0" }, { standard: "DIN", designation: "St 44-3 U" }],
  // S275JR
  "Metal/Steel/Steel-S275JR.FCMat": [{ standard: "DIN", designation: "St 44-2" }, { standard: "SS", designation: "1412" }],
  // S335JO
  "Metal/Steel/Steel-S335JO.FCMat": [{ standard: "EN", designation: "S355J0" }, { standard: "DIN", designation: "St 52-3 U" }],
  // S335JR
  "Metal/Steel/Steel-S335JR.FCMat": [{ standard: "EN", designation: "S355JR" }],
  // S335N
  "Metal/Steel/Steel-S335N.FCMat": [{ standard: "EN", designation: "S355N" }],
  // S340MC
  "Metal/Steel/Steel-S340MC.FCMat": [{ standard: "DIN", designation: "QStE 340 TM" }, { standard: "ASTM", designation: "A1011 HSLAS-F Grade 50" }],
  // S355J2G3
  "Metal/Steel/Steel-S355J2G3.FCMat": [{ standard: "DIN", designation: "St 52-3" }],
  // S380MC
  "Metal/Steel/Steel-S380MC.FCMat": [{ standard: "DIN", designation: "QStE 380 TM" }],
  // S420MC
  "Metal/Steel/Steel-S420MC.FCMat": [{ standard: "DIN", designation: "QStE 420 TM" }, { standard: "ASTM", designation: "A1011 HSLAS-F Grade 60" }],
  // S420N
  "Metal/Steel/Steel-S420N.FCMat": [{ standard: "DIN", designation: "StE 420" }],
  // S460MC
  "Metal/Steel/Steel-S460MC.FCMat": [{ standard: "DIN", designation: "QStE 460 TM" }],
  // S500MC
  "Metal/Steel/Steel-S500MC.FCMat": [{ standard: "DIN", designation: "QStE 500 TM" }, { standard: "ASTM", designation: "A1011 HSLAS-F Grade 70" }],
  // S550MC
  "Metal/Steel/Steel-S550MC.FCMat": [{ standard: "DIN", designation: "QStE 550 TM" }, { standard: "ASTM", designation: "A1011 HSLAS-F Grade 80" }],
  // St E 460
  "Metal/Steel/Steel-St-E-460.FCMat": [{ standard: "EN", designation: "P460N" }],
  // X2CrNiMoN17-13-3
  "Metal/Steel/Steel-X2CrNiMoN17-13-3.FCMat": [{ standard: "AISI", designation: "316LN" }, { standard: "UNS", designation: "S31653" }, { standard: "SS", designation: "2375" }],
  // X2CrNiN24-4
  "Metal/Steel/Steel-X2CrNiN24-4.FCMat": [{ standard: "EN", designation: "X2CrNiN23-4" }, { standard: "UNS", designation: "S32304" }, { standard: "SS", designation: "2327" }],
  // X3CrNiMo13-14
  "Metal/Steel/Steel-X3CrNiMo13-14.FCMat": [{ standard: "EN", designation: "X3CrNiMo13-4" }, { standard: "UNS", designation: "S41500" }],
  // X5CrNi18-10
  "Metal/Steel/Steel-X5CrNi18-10.FCMat": [{ standard: "AISI", designation: "304" }, { standard: "UNS", designation: "S30400" }, { standard: "SS", designation: "2333" }],
  // X5CrNiMo17-12-2
  "Metal/Steel/Steel-X5CrNiMo17-12-2.FCMat": [{ standard: "AISI", designation: "316" }, { standard: "UNS", designation: "S31600" }, { standard: "SS", designation: "2347" }],
  // X6CrNiTi18-10
  "Metal/Steel/Steel-X6CrNiTi18-10.FCMat": [{ standard: "AISI", designation: "321" }, { standard: "UNS", designation: "S32100" }, { standard: "SS", designation: "2337" }],
  // Ti-6Al-4V (Grade 5)
  "Metal/Titanium/Ti-6Al-4V.FCMat": [{ standard: "UNS", designation: "R56400" }, { standard: "ASTM", designation: "Grade 5" }],
};
