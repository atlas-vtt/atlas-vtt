# Scan fixtures

`scanBoxes.json` holds seven statblock boxes as a scanned book gave them: the lines a text recogniser
read in each box and the words of the page's embedded text layer, with their places on the page, and
the few words of the page and of the book that are spelled like the statblock's name. The last two
boxes also hold the second looks their scans took: the places asked about and what was read there,
at numbers in the one and at a line of text in the other.
`scanBoxes.expected.json` holds the fields read from each box.

The statblocks are Axe Beak, Adult Red Dragon, Berserker, Succubus, Shrieker Fungus, Triceratops and
Water Elemental. Their text
is that of the System Reference Document 5.2.1, as recognised, misreadings included:

> This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.

Nothing else of any book belongs here. The companion statblock of the tests (`syntheticBox.ts`) is
invented for them.
