# Import and export

After an import or an export the app lists what was left out or looks different. Agents get the same
list as `leftOut`.

## Bringing something in

Press "Import", or drop a file on the board. It goes where you drop it, or to the right of
everything else. One undo takes it off again. You can also paste cells from a spreadsheet.

| File | Becomes |
| --- | --- |
| PDF | One picture for each page |
| PowerPoint `.pptx` | One section for each slide, with shapes, text, pictures, lines, tables and charts you can edit |
| Excel `.xlsx` | One table, from the sheet and the cells you choose |
| Word `.docx` | Texts, tables and pictures, below each other |
| Excalidraw `.excalidraw`, `.json` | Shapes, lines, texts and pictures |
| `.csv`, `.tsv`, `.txt` | One table. The first row has the names of the columns |
| PNG, JPEG, GIF, BMP, WebP, AVIF, SVG | Pictures |
| `.whiteboard` | A new board, not something on this one |

For Mermaid text use "Diagram" in the `+` menu. It takes flowcharts with subgraphs and styles, and
sequence, class, ER and state diagrams, which become frames and arrows you can edit. A mindmap
becomes a mind map, a gantt chart a schedule, and a pie chart a table with a chart. The app says
what it left out.

A file can have 100 MB. Files from old versions of Office (`.doc`, `.xls`, `.ppt`) and files with a
password are refused. Save them as a new file without one first. Macros never run, and nothing that
a file points to is fetched.

### What does not come along

**PDF.** The words on a page are only a part of the picture. You cannot edit them, but search finds
them and a screen reader reads them. At most 40 pages at a time: write `1-3, 5` to choose. The pages
are drawn in your browser, so agents cannot do this.

**All Office files.** Comments and macros. Shadows and other effects. Fonts that we do not have
become similar ones. A text has one font, size and side: where there were several, the board has
one. A fill of several colours becomes one colour. Charts keep their stacking, and a line over
columns, which always has an axis of its own at the right. Charts with depth are flat, and of other
charts of two kinds only the first is there.

**PowerPoint.** Things that move are there from the start. SmartArt becomes plain shapes or an empty
box. A video is only a picture. Speaker notes come along. Hidden slides do not, unless you choose
them.

**Excel.** A formula becomes its last result. Charts and pictures on the sheet, colours that depend
on a cell, and hidden rows and columns stay behind. Merged cells stay merged. A table holds 32
columns, 256 rows and 2,000 letters in a cell.

**Word.** Footnotes, what stands at the top and bottom of each page, and words that a tracked change
took away. Mathematics becomes plain letters.

**Excalidraw.** The hand-drawn look becomes plain, and hatched fills too. See-through lines are
solid. Locked things come in unlocked. Groups in a group become one group.

**CSV.** Formulas come in as text, because a file from elsewhere should not calculate unasked. Tick
"Keep formulas" before you choose the file, or when you paste cells, to have them calculate. The
headings count as row 1 there, as in a spreadsheet, so `B2` is the first cell below a heading.
Something like `007` or `1,234` stays text.

## Taking something out

Press "Export" for the whole board, or choose frames first for a part of it.

| Kind | Good to know |
| --- | --- |
| PNG | Up to 4 times the size, with or without a background. You can also copy it |
| JPEG | Up to 4 times the size, on white or on the colour of the board |
| SVG | Sharp at any size, with or without a background. You can also copy it into a drawing program |
| PDF | All on one page, or one page for each frame that is not inside another. Text can be selected |
| PowerPoint `.pptx` | One slide, or one for each such frame. Shapes, text and tables can be edited |
| Table as CSV | One table |
| All texts as CSV | A line for each text: what it is, the section it is in, its tags and its author |
| Board file `.whiteboard` | To open as a board again, here or on another server |

"Print", or Ctrl or Cmd P, prints the whole board or what is chosen on one page, or the slides one to
a page, as in a presentation. Up to 100 pages at once. Your browser then asks for the printer.

What is different in the file:

- **PDF.** The descriptions of frames are in it, but it has no tags for headings, so a screen reader
  gets the texts in no special order. SVG and PowerPoint files have the descriptions as well.
- **PowerPoint.** Every shape stays a shape of that kind. Charts and schedules are groups of shapes.
  A turned table is straight. A pen stroke has one width. A program without our fonts can break
  lines at other places. What a frame cuts off on the board shows whole.
- **All texts.** Comments are not in it. The author is known for notes that somebody has taken as their
  own, or wrote while private notes were on.
- **CSV.** It has the results of formulas, not the formulas. Merged cells have their words in the
  first cell. Text that a spreadsheet would run as a formula has a `'` before it.
- **Board file.** It has no comments, reactions or history. It is at most 32 MB. **It has the hidden
  part of cropped pictures.** The other kinds do not.

Letters that none of our fonts have show as empty boxes in a PDF, and the app names them. Emoji
there have one colour.
