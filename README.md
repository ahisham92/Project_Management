# Project Control

A web platform for running projects the way the Sibline Port control workbook does it:
deliverables carry **weights**, progress is reported against a **planned curve**, and
**hours booked** are measured against the budget those hours are earning.

It replaces the spreadsheet with something several people can use at once, from anywhere,
across a whole **portfolio** of projects.

## Two doors, one address

The site opens on a choice rather than dropping everybody into one application:

| Door | What is behind it | Where |
|---|---|---|
| **Project Management** | Everything described in this README — programme, progress, budget, the register, the resource plan, the minutes. | `/projects` |
| **Comment Response Sheet** | Answering a client's comments on a submission: every comment, who it is for, what was done about it, whether it is closed. | `/crs` |
| **Specs Writer** | The master specification, section by section, and each project's amended copy of it, issued in the house Word format. | `/specs` |
| **MarineTwin** | The digital twin of a structure after handover: its Revit model in 3D, its sensors, and its condition judged against the design Triton did for it. | `/marinetwin` |
| **Selecao+** | The unit's workload and profit plan (the app that was called Workload): timesheets in, each project's budget against what it has earned, who is carrying what. | `/workload` |
| **Iris** | AI tools on your phone: a tool working on its own (the Sketch ProMax autopilot first) sends its questions and progress here, and you answer with one tap from your phone. | `/iris` |
| **TritoMoor** | Static mooring analysis — alongside, Mediterranean and ship-to-ship: line, bollard and fender loads, single line failure, fender design and the Word report. One self-contained page that runs in the browser. Projects are kept on the site under each account and save themselves as you work (earlier versions kept, any of them can be brought back), and can be shared with colleagues who have TritoMoor to view or to edit; `.trito` files can still be uploaded and downloaded. Berths can be drawn as a quay wall, an open deck on piles, or a jetty in the sea. To update it, replace `app/tritomoor/tritomoor.html`. | `/tritomoor` |
| **SiteTwin** | The construction sequence: a project's IFC model from Revit, set in the real surroundings of its site, played back as a few-minute video of the build with its plant and crews. Reads the model's location, elements and storeys and drafts the sequence today; the environment and the rendered video are next. Its own repository is `ahisham92/sitetwin`, copied in as `sitetwin_app`. | `/sitetwin` |
| **Talus** | Slope stability for cut slopes, embankments and revetments, live as you type and on a phone: Morgenstern-Price, Spencer, Bishop and Janbu on the critical slip surface for every load case (long term, short term, rapid drawdown, earthquake to EN 1998-5 with Newmark displacement), rock and Accropode armour for revetments, the steepest safe slope, and a 3D view of how the slope would fail. Its own repository is `ahisham92/talus`, copied in as `talus_app`. | `/talus` |
| **GeoProMax** | Settlement under footings, rafts, buildings, tanks, pile groups and embankments, live as you type and on a phone: layered soils from 24 typical ones with a water table, foundations at their founding depth applied in stages, Boussinesq or Westergaard stresses, immediate settlement, primary consolidation (Cc, Cr, OCR, or mv) with Terzaghi's rate and wick drains, and creep. Sub-layers refine until the answer converges, and every foundation is checked against the settlement and tilt limits for what is being built. Bearing capacity is checked for every foundation. A link with CSI SAFE reads its soil pressures, gives back subgrade moduli, and shows the rounds converging. A contour plan you can play through time, a section with the stress bulbs, and a printable report. Its own repository is `ahisham92/geo-promax`, copied in as `geopromax_app`. | `/geopromax` |
| **Pontoon** | Floating pontoons and their guide piles to AS 3962, AS/NZS 1170.0/1170.2, AS 4100, AS 3600, AS 1720.1 and AS 2159: concrete, framed and modular pontoons and wave attenuators, sized from the boat and the number of berths, with every check's clause and working, a 3D marina view, animated mode shapes, heeled sections, pile diagrams, a printable report and an IFC4 model for Revit. Its own repository is `ahisham92/pontoon`, copied in as `pontoon_app`. | `/pontoon` |
| **JEDSA** | Structural analysis and design: 2D and 3D frames and shells with automatic meshing, load combinations, settlements and springs, seismic to EN 1998 (accidental torsion, vertical component) and design to Eurocodes, ACI and BS. One self-contained page that runs in the browser; copied in from `ahisham92/JEDSA`. | `/jedsa` |

They are **two jobs in one application and one database**. One sign-in covers both, one web app
on the host serves the pair, and — because it is one database — a comment is against a document
the register numbered, owed by one of the project's own trades, and answered by a real account.

### The look: the CDT SDK's theme and controls

Every door wears the theme of the [CDT SDK](https://github.com/Dar-Structural-Computational-Design/CDT-SDK)
(Dar Structural Computational Design's shared library for its desktop tools). The SDK is WPF, which
a browser cannot load, so `app/static/cdt/` carries a port of it: the four palettes (Dar teal or
CDT blue, light or dark, switched from the account menu at the top right), the state ladder every
control follows (rest, hover, pressed, disabled, keyboard focus), and web versions of its custom
controls: InfoBar, DialogHost, EmptyState, StepIndicator, UtilizationBar, NumberBox (arithmetic
and units), SearchableComboBox, CheckComboBox, DataGridFilter, DropDownButton, BusyDots, Skeleton,
ToggleSwitch, StatusDot, InfoTip. They are progressive enhancements over the plain HTML, so every
page still works with JavaScript off. `/kit` (**Controls and colours** in the account menu) shows
each one working, labelled with the class or macro that makes it; the macros are in
`templates/partials/cdt.html`.

### About the comment response sheet

A client reads a submission and sends back a register of comments. Upload their own review
response form and it is read whole: the header, every comment, and the discipline each one is
against, matched to the trade that owes it. Or raise an empty sheet and type the comments in.

Then answer it. The client's words down the left, ours down the right, and every cell on the
right saves itself as it is typed — the response, the returned code, the sign-off, the trade
and the date it is owed by. Their columns are not editable from those cells: answering a
comment by editing it is not answering it. Each comment carries a thread and whatever files
belong to it — a marked-up PDF, a photograph.

**What goes back out is the client's own workbook**, patched rather than rebuilt, so their
letterhead, their drawings and their printer settings come back exactly as they arrived. A
sheet raised here goes out on the blank form in `app/forms/`.

A **Code C or D** is the programme's business too: from the sheet, record it against the
deliverable and that line takes another revision, drops back to the step the project nominates,
and is rescheduled around a new submission date.

**The sheet that kept its work in your browser** is still mounted, at `/crs/classic`. Nothing
shared lives in it any more — everyone had their own copy and two people never saw the same
sheet — but whatever is still in somebody's browser can be opened and exported from there. See
[The older, browser-kept sheet](#the-older-browser-kept-sheet).

**Python only.** No Node.js, no npm, no build step, and nothing to compile. The database
is SQLite, which is part of Python itself. It needs six packages: Flask, Waitress,
openpyxl (for the Excel round trip), reportlab and pypdf (for the PDFs and for compiling
attachments into them) and anthropic (for Carmen).

### About THEMIS (structural specifications)

Every project's specification starts from the same master sections and gets amended. Left to
Word, each project drifts: a section retyped in Normal instead of the MasterSpec styles, a
paragraph numbered by hand, a header from the last job. THEMIS, the structural specifications app (formerly the Specs Writer, at `/specs`), keeps **one master
text** of each section and makes every project's copy of it **known**.

- **The library** (`/specs/library`) holds the master of each section. An administrator reads
  sections in from `.docx` — several at once — and edits them as plain text. Every save is kept
  as a version. A section typed in Normal or List Paragraph is read from its typed numbers and
  its list levels, so it comes in at the right levels even though it was not drafted in the
  house styles; check it reads right. Old `.doc` files are read as they are.
- **A project specification** has the project's header lines, document code, revision and file
  naming, its **choices** (options such as LEED version or standards basis that switch the
  master's conditional paragraphs in and out) and its **words** (variables such as
  `{{engineer}}` filled in wherever the text uses them). It takes a copy of each section it
  needs. It can also start from an earlier project's specification (*Start a new project from
  this one*), taking its header, choices and amended sections.
- **Amending** a section marks every difference from the master it was copied from: added,
  reworded (with the master's words beside it) and dropped. The *Amendments to the master* page
  lists them all for review before issue. Reading in a project's own old Word files lines them
  up against the master the same way, which is how an old project is brought into line.
- **When the master changes**, a project's section says so, and *Bring in master vN* takes the
  new wording for every paragraph the project never touched while keeping its own amendments.
  An administrator can go the other way too: *Make this the master*.
- **Issuing** writes each section as a `.docx` in the **house template** — the styles
  (SCT, PRT, ART, PR1 to PR4, EOS), page, header and footer — with the numbers done by Word's
  own list, so they stay right when somebody edits the file. The built-in template is the
  MasterSpec layout; an administrator can upload one of the office's own sections as the house
  template instead, and its formatting is used exactly. A project's sections can also be issued
  as **Word with tracked changes** (every amendment to the master as Word's own insertions and
  deletions, to accept or reject in Word) or as **one PDF**, section by section or all at once.
- **Reading as a book.** *Read as a book* lays a project's sections (or one master section) out
  as issued, two A4 pages side by side, and the page turns over like a book's: the arrows, the
  page edges or a swipe. On a phone it shows one page at a time.

**Editing** a section opens it as a page laid out the way it is issued, with a ribbon as in
Word: *Home* (undo and redo, the paragraph styles PART to PR4, note and table, level in and out,
move up and down, find and replace, change case), *Insert* (table, editor's note,
cross-reference, project word, choice, condition, symbols), *Table* (rows and columns, shown when
the cursor is in one), *Review* (spelling, show notes, conditions and fields, word count) and
*View* (zoom, the navigation pane, paragraph marks, plain text). Enter starts a new paragraph at
the same level, Tab and Shift+Tab change the level, Alt+Up and Alt+Down move it, and a
paragraph pasted from Word keeps its levels. Ctrl+S saves and stays. Each paragraph keeps its
identity, so amendments and cross-references follow it.

The plain text (*View → Plain text*) uses one line per paragraph: `#` a PART, `##` an article,
`-` to `----` the paragraphs under it, `//` an editor's note that is never issued, `| a | b |` a
table row, and `{if leed=v4.1}` at the start of the text for a paragraph that only some projects
get.

**Reading a specification whole.** What goes wrong in a set of forty sections is where they
meet, so the Specs Writer reads across them:

- **Live cross-references.** Text refers to a section as `{ref:033000}`, to an article by its
  title as `{ref:CURING}` or `{ref:033000/CURING}`, and to any paragraph as `{ref:#id}` (the ¶
  beside a paragraph copies it). They are written out — `Section 033000 "Cast-in-Place
  Concrete"`, `Article 3.7`, `Paragraph 2.4.B` — from the numbers as they stand for the project,
  on the page and in the issued `.docx`. Add, drop or switch off a paragraph and every reference
  to it moves; point at something taken out and the checker says so instead of issuing it. The
  checker can turn references typed as numbers into live ones.
- **One basis of standards.** The project's *Standards* choice is BS EN, ACI/ASTM or both. The
  **Standards** page keeps the equivalents (ASTM C150 = BS EN 197-1 and so on) and the withdrawn
  and superseded ones; every citation is put on the basis when shown and issued, and on *both*
  each is cited with its equivalent. The master text is never changed by it.
- **The checker** (*Check* on a project, and on the library) lists references that point
  nowhere; standards that are out of date, with a one-click replacement; citations the basis
  cannot convert; discrepancies (the same property — cover, slump, w/c ratio, cement content and
  so on — given different values, a section cited under the wrong title, a standard in two
  editions); values written out many times, with a one-click change into a project word; the
  same paragraph said in several places (advice only: it never holds an issue); and conditions or words that are not set up.
- **Choices** are grouped under headings, and a question can take several answers (tick all
  that apply); a condition holds when any of them matches. *Add the suggested questions* on the
  options page fills in the starting list without changing anything already there.
- **Nothing is issued until the check is settled.** Each item on the checker is **kept** (the
  text stays as it is), **amended** (a box opens under it with the paragraph and a proposed
  amendment to edit and save; the amendment is shown under the item with what it said before,
  and can be amended again) or **removed** (the sentence goes, or the paragraph if it was its
  only sentence). A reference to a section the specification does not include is offered as a
  reference to the applicable codes and standards instead. Each language suggestion is accepted
  or rejected. A whole group can be kept at once, and a settled item can be opened again. *Issue all* holds a
  project while anything is open. The hold is a tick box on the project page; with it off,
  *Issue all* still stops when a reference points at a section the specification does not
  include, or at a paragraph its choices switch off, and it can be issued anyway from there.
- **Where each item is.** An item names the section with its title, the part and the article
  it sits under and the paragraph's number, links straight to the paragraph, and shows the words
  it is about marked in the text.
- **Sections follow the choices.** A library section can say when it belongs in a project
  (`fenders!=None`, `precast!=None`), on its edit page. A project's *Add from the library* ticks
  the ones its answers call for, the checker says when one is called for and missing or ruled
  out and still in, and an answer nothing in the library is written for (waterproofing by liquid
  membrane with no section for it) is said on the project page and on the check.
- **Choices inside a paragraph.** The alternatives MasterSpec writes in `[brackets]` become
  `{anchor_rods=A325M: ASTM F3125, Grade A325M}`: the words after the colon are issued only for
  projects that chose that answer. Brackets left in the text are listed by the checker.
- **Steps.** A project page runs *Project*, *Elements*, *The brief*, *Sections*, *The story*,
  *Check*, *Review*, *Issue*, one step in view at a time, with Next and Back buttons and the state of each
  at the top. The project's location sits beside its client.
- **The story: the questions answered in 3D, level by level.** *The story* (step 5, *Next: the
  story*, and *▶ The story* at the top of the project page) is where the questions are answered:
  `/specs/sets/<id>/story`. The levels run as a path across the top, from deciding the project to
  looking after the finished structure, each a stop (✓ answered, the open one with what is left,
  a padlock while locked) with *You are here* over the one shown. Beside the site in 3D, each
  level opens with a few lines of the story of the works told for this project (the building, the
  quay or the bridge, its elements, its post-tensioning and precast; `NARRATIVE` in
  `app/specs_inputs.py`), how much of it is answered, and its stops; the picture zooms to the
  level's stations, and an engineer in a hard hat walks from station to station as the questions
  are answered **one at a time**: each on its own card with its picture (the question's drawing,
  else a picture added to it, else its station drawn), what it means, and *What the codes say*.
  *Next* brings the next card up at once (a single answer picked moves on by itself; a typed
  one with Enter or *Next*) and saves that answer behind it (`only=<key>` on the station's POST,
  queued one at a time, no page reload; the level's cards are fetched ahead and kept with their
  answers, and a card save leaves out the specification's sentences, so it is light). An answer
  a save turns down is named under the card with *Go back to it*; a suggestion shown on its own card is accepted when it is
  moved past with *Next*, or changed first. *Back* goes to the card before, *Skip for now* leaves
  one open. After the level's last question the story goes on to the next level by itself after a
  moment (*Stay on this level* holds it; *On to level N* goes at once); *Next level* stays locked until the level is done. A new project opens straight on
  the story at level 1. The brief (level 1) is asked the same way, **one question a card**
  with its picture and *Next*, with no Save button; *Finish the brief* on its last card puts in
  the sections it calls for (ticked to confirm) and the story goes on to level 2 by itself. A
  question can't be passed without an answer. On a brief not yet decided the answers others
  hang on (what the project builds, a steel frame, precast, post-tensioning, demolition,
  waterproofing, stairs; `BRIEF_GATES`) start unpicked, so nothing is assumed. It asks only what applies (`BRIEF_WHEN` in
  `app/specs_inputs.py`): marine furniture once the project builds marine structures, the
  steel's protection, fire and design once it has a steel frame, the bridge items for a bridge,
  the precast and post-tensioning details when it has them, and so on. A rule may need several
  answers (hollow-core, double tees, faced and insulated panels and stadia: precast *and* a
  building) or either of two (`ANY`). **What the brief does not ask is off for the text**
  (`scoped`, through `chosen_for`): hollow-core left at Yes on a quay counts as No, so its
  paragraphs and questions are not there. **Questions and options follow the works:** library
  paragraphs carry conditions on what the project builds and its elements (a roof, a floor
  hardener, interior cover for buildings; marine cover for marine structures or marine
  exposure; `;` in a condition means *or*), and a question's options can too (`choice_when` on
  a question, from the library file: "high towers" only for buildings, the splash zone
  only for marine or bridge works or marine exposure; `"*"` leaves out a question of optional
  words). A project with no buildings is asked about "the structure", not "the building".
  Words that name other works (a tower or transfer slab, a bridge pier, a quay or berth;
  `OFF_WORDS` in `specs_questions.py`) also take out untagged options, the suggestion and
  the "such as" examples in a question's help and explanation, on new and existing projects
  alike; a suggestion or option of that kind accepted before is shown as **Answer again**.
  Until the brief is first
  confirmed the site is a **bare plot**: the drawing board alone, and each choice adds its piece
  at once (the building, the quay on the sea, the bridge, the steel frame, the cranes), with no
  save and no reload; each part is kept in the background as it is chosen (`partial=1`, which
  neither decides the brief nor puts in a section). Confirming it puts in the sections it calls
  for, as before, and the whole site appears. Every brief choice that has a drawing shows it.
  *Where is the project?* (`PLACE_KEYS` in `app/specs_questions.py`) is asked as a city and a
  country to pick, filled in from the project's own. On *Inputs at a glance* a station, the brief
  included, shows its answers (the brief only what applies), with a button to answer them one
  by one on the story.
  *Details* is kept as the **list view** of the same questions, linked from the story.
- **Details: the questions the sections ask.** Once the sections are chosen, *Details* asks
  only what those sections need, grouped the way an engineer thinks (project information,
  concrete materials, concrete mixes and properties, placing and curing, formwork,
  reinforcement, post-tensioning and precast, structural steel, decking, stairs, waterproofing,
  demolition and shoring, repair and so on), one group per page with *Save and next*. Each
  question shows the master's own answers as buttons, a *Specify* box for a number or words of
  your own, and *Leave out* where the words are optional; an optional phrase is a plain Yes/No.
  One answer is written into every clause that asks it, in every section (*Fills 11 places in
  033000* lists them). A question about an element (the concrete class, the cover) is answered
  once for all elements or, with *Different for some elements*, per element the project has.
  Questions the master already suggests an answer for are folded to one line each under
  *Suggested from the master* and written in when the group is saved with the suggestions ticked as reviewed, so the engineer opens
  only what differs and answers the few under *Needs your answer*. Until answered, a clause
  keeps the master's words, and the check lists the groups not yet answered. The questions
  themselves (wording, group, suggestion) come with the library file, not with the code: an
  administrator loads the office's question library with *Add and update*, and a project that
  took a section before brings the new master in on the section's page.
- **Told as a story.** By default *Details* walks through the questions as chapters in the
  order the works are built: the project, before work starts, preparing the site, the
  ingredients (cement, sand, aggregate, water, admixtures), the mix, the moulds, the steel
  inside, the pour, the steel frame, keeping water out, bridges, proving it, looking after it.
  Each chapter takes whole groups and says in one line what it covers; *Show by group* goes
  back to the groups (`STORY` in `app/specs_questions.py`).
- **The inputs at a glance: the project's story in levels.** *Inputs at a glance* on the project
  page (and on *Issue…*) draws the works in 3D, isometric, in the browser, and walks the
  questions as **levels**, in the order the works are built: the brief, the project, before work
  starts, the site, the moulds, the steel inside, the ingredients, the mix, the pour, the tests,
  then the steel frame, waterproofing, bridges and maintenance. **Level 1 is the brief**: what the
  project builds and the systems it uses, decided there (or on the project page) before any
  question opens. A saved project goes back to it with *Start from the brief* on the project page: a change there lists the sections it calls for to tick and confirm before any is put in, names (and leaves in) the ones it no longer calls for, and reopens only the levels it puts new questions in, since a level fully answered is never locked. **The site is drawn from it**: a building, a quay on the sea with its piles and
  fenders, a bridge over its river; the steel frame when it has steel framing, the precast yard
  with its casting bed, post-tensioning tendons, crane rails and the crane, shoring; the moulds
  for its elements (a footing, a column, a wall, a slab on its props) and the cage in the colour
  of its bars. The plant works the way it does on site: cement from the silo, sand and stone up
  the belts, water and admixtures through their pipes into the mixer, the truck to the pump, the
  boom into the formwork the cage was lowered into, cubes to the lab, each moving once its
  level is answered, and the structure goes from faint to built once the pour is. A path runs
  through the stations level by level, with the levels as a row above the picture. Each station
  carries a pin (green answered, amber suggested and not accepted, red still to answer, grey
  padlock locked); click it to zoom in and **answer or change its questions there**, saved to the
  project as on *Details*. The **levels open in turn**: one is locked until every question before
  it is answered, a suggested answer counting only once the engineer ticks to accept it; *Next*
  and *Play the story* stop at a locked level and say what is left. The same summary is written
  out underneath as tables, for reading, printing and phones (`app/specs_inputs.py`,
  `templates/specs/_station.html`, `_decide.html`, `static/spec-inputs.js`, no library).
- **The check, on the works.** *Check* shows the same 3D works with each open finding (the
  model's grades, references, outdated standards, standards off the basis, discrepancies, set-up
  and language) pinned at the station of the section it concerns; clicking a station lists them,
  each opening its item on the check below.
- **What a question means.** Clicking a question (or the *i* beside it) opens a panel on the
  right with what it means and how to choose, a drawing of it, and **what each code says**:
  every code and clause that governs it and what that clause says, whatever the project's
  basis, grouped by family (ACI, ASTM and AISC; BS and BS EN; SBC) with the project's own first.
  Under each clause, an administrator adds a **screenshot of it** from the office's own copy of
  the code (choose a file or paste one with Ctrl+V), and can reword the explanation or its list
  of codes; every project then sees them. The explanations and screenshots travel in the library
  file with the questions; the drawings are the app's own. Clause numbers are for the
  editions named, to be checked against the office's copy.
- **Elements, as the project has them.** The elements tile list covers piles, foundations, slab
  on grade, columns, beams, floors, walls, basement walls, retaining walls, precast, deck and
  so on, ticked by hand or from the model; each project keeps its own list, and per-element
  questions ask only about the elements it has.
- **Progress while it loads.** Reading in a library file, uploading Word files or a model, and
  downloading an issue show a bar with the percentage done; a library file is read section by
  section so a large one never times out.
- **The check, one group at a time.** The checker shows one group of items per view with the
  group list beside it, so a long check reads as steps too.
- **Blanks to fill.** The master's choices left in `[square brackets]` and its `<Insert ...>`
  places are listed section by section on *Fill the blanks* (step 4), each paragraph shown with
  its blanks numbered. Pick one of the bracketed answers, type your own, or leave it out; the
  answer is written into the project's text in place of the blank and shows as an amendment.
  *Same answer wherever this blank appears* fills every copy of it at once.
- **Three kinds of specification.** The office issues three: **03A** (British Standards, in the
  NBS layout: `E30 - TITLE`, clauses numbered `110`, `120`), **15A** (American, MasterSpec; marine
  works go under it too) and **16A** (Saudi Arabia, MasterSpec, with SASO / SABER conformity). A
  project is one kind; the library keeps each kind's sections apart (the same number can exist in
  each), each kind has its own house template, and a new project starts with the kind's
  standards basis and spelling. A file named `STD15A_SPC_033000_…` or `SPC-16A-…` is read into
  that kind. Sections read in before the kinds existed became 15A.
- **Elements.** The second step shows what the project builds as picture tiles (piles,
  post-tensioned slabs, fenders, bridge bearings, bentonite waterproofing and so on); ticking one
  answers the question behind it. The questions keep their pictures too where every answer has
  one.
- **From the model.** A project can be started, or its elements set, from the structural model.
  A Revit `.rvt` is a closed format nothing outside Revit can read, so export it: an **IFC**
  (File → Export → IFC; `.ifc` or `.ifczip`) or a **schedule** (View → Schedules, then File →
  Export → Reports → Schedule, `.txt`/`.csv`, or an `.xlsx`). The elements found tick their
  tiles, the concrete grades found fill the concrete class if it is blank, and a grade that is not
  realistic (3 MPa, 40000 psi where 4000 was meant) is shown on the project page and listed on
  the check as critical; one that is only doubtful (C12/15 in a column, C25/30 at sea, a very
  high strength, a bare C30 that could be a cylinder or a cube value) is listed as a warning.
- **Sections arrive with the answers.** A library section says when it belongs (`fenders!=None`,
  or `*` for every project of its kind; blank means it is only ever added by hand). Answering a
  question or ticking an element that calls for a section adds it at once and says so; one no
  longer called for is said once, with a button to take it out. A section added by hand from the
  library sets the answers that call for it, as if they had been picked; taking it out again
  (tick it and *Take the ticked out*, or *Take out* on its row) puts those answers back. A
  section taken out by hand stays out, and the check asks for it to be accepted. An answer the kind's library has no section for says which other kind has
  one to borrow.
- **Whose projects.** The start page lists *My projects* first; everybody else's are folded
  under *Other people's projects*, and any of them can still be the starting point of a new one.
- **Hidden text.** Words Word hides (hidden formatting, or a style that hides its text, such as
  the editor's notes) are kept as notes, shown on the page and never issued; hidden words inside
  a paragraph Word shows go into a note beside it.
- **Language.** The *English* choice (UK, UK with -ize, or US) and the checker's language list
  suggest one spelling throughout (colour, aluminium, centre, metre as a length but not a cover
  meter), common spelling mistakes, grammar (the same word twice, "a" or "an", "shall conforms",
  "shall be provide", stray spaces) and the office's wording
  (*Standards and wording* page). Each is only a suggestion: the engineer accepts it, types
  something else and accepts that, or rejects it — and a rejected one is not suggested again.
  Quoted titles, references and variables are never touched, and nothing leaves the server.
- **SI units.** Imperial figures (°F, psi, ksi, inches, feet, lb, mils, gallons and so on) are
  offered in SI. Where both are given, the imperial one in brackets goes — and where the two
  disagree (25 deg. C (68 deg. F)) the checker says so and leaves it to the engineer. The unit
  suggestions can be accepted one by one or all at once.
- **New editions.** Nothing learns of a new edition by itself: the publishers have no open feed.
  An administrator adds the superseded edition to the withdrawn list on the *Standards and
  wording* page, and every project's checker then lists each citation of it with a
  replace-everywhere fix. Citations dated more than 15 years ago are listed to be looked at, and
  an undated citation always means the current edition.
- **Scope.** *What the project builds* (marine structures, buildings, or both) and *Crane rails
  and cranes* are questions like the others: a paragraph can be only for one of them
  (`{if structures=Buildings}`, `{if cranes=Yes}`), and a project with no buildings is offered
  "structure" wherever the text says "building" (not in "building products" and the like).
- **Old Word files.** Sections can be read in from Word 97–2003 `.doc` files as they are, with
  the same styles, list levels and tables as a `.docx`.
- **The library file** (*Download this library* / *Load it* on the library page) carries every
  section (with its kind), question, word, standard and each kind's house template in one `.zip` — a backup, a way to
  move a library between sites, and how a library starts with the office's own sections without
  them being kept in this repository. Loading one asks what to do with the sections already
  here: *add and update* (the file's text becomes their next version), *add only what is new*
  (nothing here changes), or *replace* (as add and update, then the sections of the file's kinds
  that it lacks are taken out, after a tick to say so).
- **Taking sections out.** Tick sections on the library page and *Take the ticked out*, or use
  the button on a section's own page. Projects that took a section keep their own copy.

**The engineer answers for the specification.** THEMIS helps to write and review a
specification; it does not replace the engineer's judgement. Its suggested answers, checks,
wording suggestions, code references and clause summaries are aids and can be wrong or out of
date, and every working page says so. A suggested answer is written in only when the engineer
ticks that they have reviewed and accept the suggestions (one they change is their own answer),
and an issue asks the engineer to confirm they have reviewed the specification, checked it
against the current codes and the project, and amended it as needed.

**Review, approval and issue.** A project is written by a team and issued under control:

- **The team.** A specification is its owner's: whoever started it (and administrators) leads
  it, and nobody else changes it until the owner names them on *Team and sign-off*, each as an
  **editor** (writes and prepares), **checker** (also checks) or **approver** (also approves and
  issues). Anybody else with THEMIS reads it, comments on it, reads what it issued, and can
  start their own copy from it.
- **Sign-off.** Each section is signed as **prepared**, **checked** and **approved**, in that
  order, several at once from the list or on the section's page. For now one person may sign
  all three, and anyone on the team signs any stage (`ONE_PERSON_SIGNS` in
  `app/specs_review.py`; set it to False to have a checker and an approver other than the
  preparer, each with the role for it). A sign-off is for the words as they stand: if the
  issued words of the section change afterwards (by an edit or by an answer), it shows
  *changed since* and must be signed again. Taking a stage back takes back the later ones too.
  With *Hold its issue for sign-off* ticked (the default for a new project), a project is not
  issued until every section is approved and no comment is open.
- **The issue register.** *Issue…* asks for the revision (suggested as the next one: 0→1,
  A→B, P01→P02), date, purpose and a note, and keeps the files exactly as sent (Word, PDF, or
  Word with the changes since the last issue marked) with who prepared, checked and approved
  each. A revision cannot be issued twice. *Download a copy* on the project page still makes a
  copy at any time; that is not an issue.
- **Nothing left in the master's brackets unnoticed.** The files never carry the master's raw
  prompts: a question not answered says plainly what is still to be specified (*[Insert
  designation]*, *ACI 318 [choose: F0 / F1 / S2, or specify]*, *[keep or delete: ", piling"]*),
  highlighted in yellow, as is any choice the master left in brackets. *Issue…* lists each
  such place with a link to its paragraph and holds the issue until they are answered, or the
  engineer ticks to issue with them highlighted.
- **Editable Word files.** Each .docx is a plain Word document: document protection and the
  read-only recommendation are taken off, and a house template saved as a .dotx goes out as a
  document. Open a section from the .zip after extracting it (Windows opens a file inside a
  zip read-only), and click *Enable Editing* if Word shows the file in Protected View.
- **Changes since an issue.** *Changes since last issue* shows, word by word, what each section
  says now that the chosen issue did not, and the answers changed since; *Word with these
  changes marked* gives each section with them as Word's tracked changes, for the revision marks.
- **Comments.** A reviewer comments on a paragraph (the speech bubble beside it) or on a whole
  section; the thread shows beside the paragraph and on *Comments*, with replies. The author, a
  checker or the lead closes it.
- **History.** Every change is kept: who changed which answer, choice, word or paragraph (with
  its number and the words before and after), who signed, commented and issued, and when;
  filtered by section, kind of change and person.
- **Two engineers at once.** A section page says who else has it open. Saving a section, the
  project page or the answers after someone else saved them does not overwrite their work: the
  section editor shows your version with a note to look at theirs first, and answers they
  changed meanwhile are kept.

**Packages of one project.** A project specified in packages (package 1 by one team,
package 2 by another) has one specification per package, each with its owner. Specifications
with the same project code (spaces and case aside) are packages of one project; *Package* on the
project page names each. *Start a new package or project from this one* gives a copy with the
project's name and code filled in, yours to edit. Each package is checked against the latest
issue of every other package of the project: a paragraph worded differently, one only one of
them has (in the sections both have), an answer or a choice made another way. *Packages* shows
each difference in red, with the other package's words struck through beside it, for the
package's team to **accept** the other package's (this package is changed to say the same) or
**keep** their own with a reason. Until decided, the project page, the THEMIS list and the
issue page say how many are open; a kept difference is flagged again if either wording changes.

**What the office has issued, and what it teaches the MTD.** Every issue is kept as a record
of its own, with the project's data as issued, and the record outlives the project:

- **Issued specifications.** The list of every issue across projects: project, kind, location,
  client, revision, date and who issued it, found by name, code, place or client. Each record
  holds the issued words of every section, the project's answers, choices and elements, and
  every amendment it made to the master text. A deleted project's record stays; only its files
  go with it.
- **Compare.** Any two issues side by side (the Jeddah job against the Lagos one): their facts,
  the answers and choices where they differ, and each section's words, word by word.
- **Answers across projects.** How every project answered every question as last issued, one
  column a project, to see what the office usually picks; with *Only where they differ* and a
  CSV for Excel.
- **Amendments for the MTD** (administrators). Every paragraph projects reworded, added or took
  out, grouped by section with how many projects made it and the words against the master's.
  An administrator writes one into the MTD (as the project wrote it, or edited first; it becomes
  the section's next version, and projects that took the section are offered it as usual), or
  keeps it out as that project's own, with a note; either can be reopened. By default it reads
  the issued records; *as they stand now* reads the projects' live words. Only administrators
  amend the MTD, there or on the library pages.

**The standards register.** Every standard the MTD and the projects cite, with its current
edition as last checked: *current*, *older edition cited*, *withdrawn*, *not checked*, and
*checked over a year ago*. The site cannot reach the publishers, so the check runs outside it:
a monthly check looks up the current editions and writes a CSV (`standard, current, status,
replaced_by, source, checked, note`) into the project's shared folder; *Download the list to
check* gives the same columns for a check by hand. An administrator loads the file, sees what
each line will do, and ticks what the register takes; a row can also be edited on the page.
What the register takes feeds the existing check: citations of an older edition, or of a
withdrawn standard, are flagged on each project with the newer one offered, and the engineer
decides whether to take it.

The Specs Writer is a program like the others: the administrator gives it to each account on
the Admin page. Only administrators change the library, the options and the house template;
anybody given the program writes project specifications.

---

### About MarineTwin (digital twin of marine structures)

Once a quay, jetty or dolphin is handed over, MarineTwin follows it through its life. Each
**asset** is made of **elements**: the structure (piles, combi wall panels, beams, the deck) and
its **quay furniture** (fenders, bollards, crane rails, crane stoppers, storm pins, ladders). Each
can carry **sensors**:

| On | What is measured | Judged against |
|---|---|---|
| Steel | Strain, ultrasonic thickness loss, displacement, tilt | Half and three quarters of S355's yield strain; the corrosion allowance; 25/50 mm; 0.5/1° |
| Concrete | Chloride at the rebar, crack width, half-cell potential | 0.2/0.4 % by mass of cement; 0.2/0.3 mm; −200/−350 mV CSE (ASTM C876) |
| Fenders, bollards | Fender reaction, bollard line load | 80 % and 100 % of the rating in Triton's quay furniture |
| Crane rails | Deviation from line and level | ±5 / ±10 mm |
| Anything | **Inspection grade**, 1 (as new) to 5 (failed), with the inspector's note | 3 is watched, 4 or 5 acted on |

The inspection grade is how damage no sensor can see (a torn fender, spalled concrete, a bent
ladder) gets reported: it is typed in on the element's page and goes into the recommendations with
its note. A fender or bollard that has ever gone over its rating stays flagged until somebody looks.
Chlorides and crack widths are trended to the year they reach their limit.

**It does no design of its own; it asks Triton.** Link an asset to a Triton section and each
element (named as Triton names it: P01, CW2) takes its **design utilisation** from Triton's saved
results, and the asset takes the project's own **corrosion allowances and design life** and its
**fender and bollard ratings**. Unlinked,
the allowances come from Triton's code defaults (BS 6349-1-4 or EN 1993-5) and the utilisation is
typed in. Triton is only read, never written to, and a site without Triton still runs MarineTwin.

For each element it answers three questions:

- **How is it now?** Every sensor's latest reading against its limits (strain defaults to half and
  three quarters of the S355 yield strain; movement and tilt are measured from installation).
- **Where is it heading?** Thickness loss is fitted as loss = a·tᵇ and projected to the end of the
  design life: the year the allowance is used up, and the design utilisation rescaled for the steel
  that would be left (a thin-wall approximation, labelled as such).
- **What should be done?** A recommendation for each element that needs one, most pressing first.


**Finding your way.** Every MarineTwin page shows the same seven numbered steps: **1 Assets** (the
list), **2 Set up** (the Revit model, where it is, its details, elements and readings), **3
Structure**, **4 Live port**, **5 Operations**, **6 Simulation** and **7 Facility** (equipment,
comfort and air, carbon and compliance, safety and security). Long pages are split into tabs, so each opens about
one screen long, with the most pressing tab first and a count on each. Moving between pages,
running a scenario or uploading a model shows Triton's loading bar: a ship sailing to the quay as
it counts up to 100%; the 3D view shows the same while it builds.

**Live port.** The next 48 hours at the berth played through the 3D twin like a camera feed:
ships waiting at anchor, taking the pilot, berthing with two tugs and sailing; cranes (or ramp
gangs, unloaders, harbour cranes) moving boxes ship to quay; tractors and people on the apron;
rain, mist, waves, the tide, a windsock, and day and night from the real sun. It plays at 10× by
default (1×, 60× and 600× too, with a scrubber marked with the day's events) from quay, crane
and drone cameras. Berthing waits while the wind or waves are over the limits, cranes stop or go
to storm pins in gusts, machines break down for a few hours, and the view says plainly when the
berth is losing time and why. A duty log under it lists what happened and what is coming. The
timeline comes from `marine_ops.live` (simulated feeds, like the Operations page).

**Big Revit models.** The 3D view reads the IFC in a background worker, showing the megabytes
downloaded and the objects built, then keeps the shapes it built on the server (gzipped, keyed by
the model and the tracked elements), so later visits open in seconds. Elements that share a
legend name (every MP1-DS03 pile) are imported numbered along the berth, MP1-DS03-01, -02…, and
monitored through the first of them.
The browser also keeps the downloaded model in its cache, so another step opens it without
downloading it again.

**A quay in legs.** A long quay bends with the shore. The 3D view traces its front from the
fenders (in order along the quay, straightened into legs), puts the land behind it and the sea in
front, and turns the longest leg, where the ship berths, to face the sea. One rail-mounted crane
works each bay between crane stoppers (Revit's Structural Connections); mobile harbour cranes work
the rest of the quay.
**From the Revit model.** Export it as **IFC** (File → Export → IFC, with *Export IFC common
property sets*, *Export base quantities* and the user-defined property sets ticked) or **glTF**.
On upload MarineTwin reads the IFC itself, with no IFC library on the server:

- **Where it is**: the IfcSite latitude and longitude (Revit's *Project Location*), or else
  `MT_Latitude`/`MT_Longitude` in the `MT_Project` property set, or else the Survey Point through
  IFC4's *IfcMapConversion* on a UTM grid (EPSG:326xx/327xx). The model's turn to grid north comes
  from the map conversion or the true north direction.
- **Its datum**: `MT_VerticalDatum` such as `CD = MSL − 0.9 m` gives mean sea level in metres above
  chart datum, so levels modelled in mCD sit against the tide.
- **Its terminal type and dates**: `MT_TerminalType`, `MT_Commissioned`, `MT_DesignLife`.
- **Its elements**: anything with an `MT_Common` property set (`MT_Kind`, `MT_Material`, `MT_Zone`,
  `MT_WallThickness`, `MT_TritonElement`, `MT_DesignUR`, `MT_Sensors`), or named the way the guide
  names them (P01, CW2, F3, BOL1, RR1). Fender and bollard ratings come from `MT_Furniture`,
  on the instance or its type. Anything else in the model (lamp posts, kerbs) is left out.

The asset page then lists the elements MarineTwin does not track yet; tick them and *Import*. Each
comes in with its GlobalId as its model reference, its position and the usual sensors for its kind.
The full modelling guide (parameters, naming, export settings) is the *MarineTwin Revit Modelling
Guide*.

**Where it is.** Each asset with a location is a point on the world map on the MarineTwin front
page, and its own page shows every element on the satellite picture of the site, placed from its
model position and the model's rotation. Leaflet is vendored under `app/static/vendor/leaflet`;
the tiles come from OpenStreetMap and the imagery from Esri World Imagery, in the browser.

**The 3D view** shows the model, each element coloured by its condition (or as built), inside the
terminal around it: the sky and the sun where they are at that place and time (so night falls at
Lagos when it falls at Lagos, with the yard lights on), the sea at the tide's level in mCD, the
temperature, wind and waves, the ship alongside (or the next one waiting off the quay) and the
cranes, tractors, trucks or cars working it. A time slider moves the clock 12 hours back or a day
on; *See under the water* shows the piles below the tide. Weather and sea level are read live in
the browser from Open-Meteo (forecast and marine APIs, no key) when the asset has a location, and
simulated otherwise. Elements are matched to the model by GlobalId, then Name, then Tag, exactly
(P1 never matches P10). Without a model it draws a schematic from the elements' positions.
three.js is vendored under `app/static/vendor/three`; web-ifc, which reads IFC in the browser, is
fetched from jsDelivr only when an IFC model is opened.

**Terminal types.** An asset is a *container*, *general cargo*, *RoRo*, *bulk* or *multipurpose*
terminal (from the model, or set on its page). The type decides the ships that call, the
equipment (STS cranes, mobile harbour cranes, ramp gangs, ship unloaders), the units counted
(moves, lifts, vehicles, tonnes), the simulation's vocabulary and the 3D scene: container stacks
and RTGs, sheds and steel coils, a car park and the stern ramp, or stockpiles and a conveyor.

**Sensors are simulated for the prototype**, deterministically per sensor, so a demonstration
berth always tells the same story; *Bring simulated sensors up to today* extends them. Real
readings come in as a CSV with the columns `sensor`, `at`, `value`; a sensor that receives real
readings stops being simulated. Models are kept under `marinetwin/models` in the data directory.

**Operations.** Each asset also has an *Operations* tab that looks at the berth at work, not just
the structure, and answers the same three questions for it:

- **What is happening now?** Wind, gust, waves, tide and current; the ship alongside; each STS
  crane working, stopped, stowed or down; and whether the berth is working normally, restricted
  or stopped, and why.
- **What will happen next?** A 72-hour wind and sea forecast against the operating limits (no
  berthing above 15 m/s or 1.5 m Hs, cranes stop at 20 m/s gust and go to their storm pins at 25),
  and each ship due: its berthing energy (BS 6349-4 / PIANC WG 33, abnormal ×1.5) against the
  fenders' rated energy, and the beam-on wind pull of its stay shared over the bollards still fit
  to use, against their capacity. The ratings come from Triton's quay furniture.
- **What should we do?** One list across weather, ships, cranes and the structure, each with a
  time: stow the cranes before a gale, hold a ship at anchor until it eases, shift a berthing
  position off a damaged fender, double up lines, slow the gantry over a rail out of line.

The last 30 days' downtime by cause, occupancy and availability sit below. **Every operational
feed is simulated for the prototype** (deterministically per asset and day), in the shapes a port
would later connect: a met forecast, the vessel line-up, crane status and the downtime log. The
limits are typical values for a container berth; the figures are indicative, not a design check.

**Simulation.** The *Simulation* tab runs the terminal hour by hour over a few weeks of ship calls:
ships wait for a berth, quay cranes work them, terminal tractors carry each box to the yard, yard
cranes stack it, and road trucks come through the gate. A scenario is a set of numbers anyone can
edit (berths, quay cranes, cranes per ship, tractors, yard cranes, gate lanes and hours, ship calls
a week, moves per call, the share of hours lost to wind). Every scenario sees the same ships, so
scenarios kept side by side differ only by what was changed. The **bottleneck** is found by running
the scenario again with one more of each resource: the addition that shortens ship stays, raises
throughput or clears the gate queue most is the constraint, and the page says when fixing it moves
the bottleneck on (more tractors often hand it to the yard cranes). It is for comparing options,
not for sizing a terminal.

**Beyond the structure** each asset has four more tabs, every feed simulated for the prototype in
the shape the real system would supply:

- **Equipment & maintenance** – the asset register (cranes, RTGs, reach stackers, tractors,
  substations, shore power, lighting, fire pumps, gate portals, HVAC) with life used and documents;
  service due against running hours, MTBF/MTTR and availability, hoist gearbox vibration against
  ISO 10816-3, and the open work orders (as from a CMMS).
- **Comfort & air** – temperature, humidity, CO₂ and noise indoors; PM2.5, PM10, NO₂, SO₂, noise
  and heat stress (WBGT) outdoors, with pollutants judged on their 24-hour mean against the WHO
  2021 guidelines.
- **Carbon & compliance** – twelve months of diesel and electricity as scope 1 and 2 emissions,
  carbon per container move against a 4.2% a year cut, shore power reported apart; and a register
  of inspections, examinations and reports (LOLER, ISPS, environmental permit, NFPA 25, IEC 60364,
  ISO 14001/45001, the quay's own inspections) with what is overdue or due in 30 days.
- **Safety & security** – days since a lost-time injury, LTIFR and TRIFR, near misses, the
  incident log, permits to work open now, ISPS level, gate access, CCTV, perimeter alarms and
  people in crane exclusion zones, plus the quay ladders from the structure.

The urgent items from every tab also appear on the Operations tab's *What should we do* list.

## Installing it on your computer

You need Python 3.10 or newer. Check with `python3 --version` (Windows: `py --version`).
If you don't have it, get it from [python.org/downloads](https://www.python.org/downloads/) —
on Windows, tick **"Add Python to PATH"** in the installer.

Then, in a terminal, from the folder containing this file:

**macOS / Linux**

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt

python run.py seed      # creates your first account and loads the demo project
python run.py --open    # starts the app and opens it in your browser
```

**Windows (PowerShell or Command Prompt)**

```bat
py -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt

py run.py seed
py run.py --open
```

The app runs at **http://localhost:8000**. Sign in with `admin@example.com` /
`changeme123`, then change the password from the account page (click your name, top right).

To stop it, press `Ctrl+C`. To start it again later, activate the environment
(`source .venv/bin/activate` or `.venv\Scripts\activate`) and run `python run.py`.

The `venv` step is optional but recommended — it keeps these two packages out of your
system Python. Without it, `pip install -r requirements.txt` still works.

### Everything `run.py` can do

| Command | What it does |
|---|---|
| `python run.py` | Start the server (add `--open` to launch a browser, `--port 9000` to change the port) |
| `python run.py seed` | Create the first account and load the Sibline Port demo project |
| `python run.py create-user` | Add another account, prompting for the details |
| `python run.py init-db` | Create an empty database with no demo data |
| `python run.py alerts` | Send the morning e-mails of what is late or due (`--now` to send straight away) |
| `python run.py marine-alarms` | Check every MarineTwin asset's alarms and e-mail the people who asked for them |

Your data lives in one file: **`data/pm.sqlite`**. Copy it to back the whole system up.

---

## What it does

| Screen | What it answers |
|---|---|
| **Portfolio** | Across every project I manage: how far ahead or behind am I, what is late, how many hours have I burned? |
| **Dashboard** | For one project. An **overview** row first — when the programme starts and finishes, the contract date, how many working days of **float** are left against it, planned against earned, and earned hours — then earned vs planned progress, the S-curve, progress and budget by trade, and what needs attention. |
| **Progress** | The full WBS. Move a deliverable to its next **status** — the status sets the percentage. Record client comments to raise a **revision**. Every update is kept as history. |
| **Schedule** | The programme: every deliverable in WBS order with its **start, duration and finish**, a **Gantt** of the whole thing, **dependencies**, and the **critical path** traced from start to end. Dates are amended here, and the whole programme round-trips to **Excel**. |
| **Finance** | Hours booked vs budget vs *earned* per trade, with CPI, forecast at completion and variance at completion — and, at the foot of the same tab, the **hours themselves**: book time against a trade and optionally a deliverable, and every figure above is built from them. |
| **Summarized Progress** | What moved between two dates: the progress gained by trade and by deliverable, **and what moved in the minutes** — the actions closed in the window, the ones raised in it, and what is still open at the end. |
| **Minutes** | Minutes of meeting: attendance ticked per meeting, what was agreed, who owns it, whether it bears on **time or cost**, open or closed. Filter, search, and export to **Word** or PDF. |
| **Carmen** | The project assistant. Ask her anything — “what is late?”, “how did last month go?” — tell her what to change, type up a meeting and say *minute this*, or say *take me to the schedule*. Anything she would change is **staged for you to approve**. She sits in the corner of every other tab too. |
| **How to use** | Every tab explained in the order you would use it, and every word in the app defined — 74 definitions, searchable. The same text drives the helper strip at the top of every other tab. |
| **Task List** | Opens on **this week**: everything the project wants of us between Monday and Sunday, compiled from the programme and both registers. One button opens the weekly meeting. Behind it, the internal register — the same record as the Minutes, kept for us rather than the client. Either register reads **as at a past date**, which is what to show a client asking where things stood then. |
| **Setup** | Deliverables, weights, trade splits, sections, **which office each trade is handled by**, the design workflow, revision rules, **teams with their working weeks and holidays**, what a minuted item may affect, and who can see the project. Dates are amended on the Schedule. **Locked** by default, and round-trips to **Excel**. |

### My actions, across every project

**My actions** (account menu, or the button on the Portfolio) is one list, by date, of what you
owe on every active project: minutes actions you own or your trade owns, client comments your
trade answers, and your trade's deliverables that are late or due in the next two weeks. Who you
are on a project comes from the meeting roster: the row with your account's e-mail (or name) and
the trade on it. A project manager also gets items owned by "PM", unassigned comments, and the
whole programme. **Everything open** drops the "mine" test.

### Updating several deliverables at once

On the Progress tab, tick lines in the WBS column (or **All shown**) and use the bar at the foot
of the list: one status for the workflow lines, one percentage for the others, one note. A line
given nothing that fits it is skipped and counted.

### Excel downloads

The Progress tab, the document register and the Portfolio each have an **Excel** button that
downloads the list as it is filtered and ordered on screen, with percentages and dates as real
numbers. The Portfolio also filters by status (Active, On hold, Complete, Archived) and searches
code, name and client; its tiles add up only what is listed. Each project row carries a small
trend line, planned dashed against earned solid, and how much each moved in the last four
weeks — read from the progress history, so it is there from the first day.

### Morning e-mails

Once a day each person gets an e-mail of what is theirs and late, or due within three days (the
My actions list, cut down). No e-mail on a day with nothing due; anyone can turn it off, preview
it, or send themselves one now under **Your account**. Nothing is sent until a mail server is set
on the host:

| Variable | Meaning |
|---|---|
| `SMTP_HOST` | the server, e.g. `smtp.office365.com` (required) |
| `SMTP_PORT` | 587 by default, 465 with `SMTP_SSL=1` |
| `SMTP_USER`, `SMTP_PASSWORD` | the sign-in, if the server wants one |
| `SMTP_FROM` | the sender; `SMTP_USER` when not given |
| `SMTP_SSL` / `SMTP_STARTTLS` | `SMTP_SSL=1` for TLS from the start; `SMTP_STARTTLS=off` for a private relay |
| `ALERT_HOUR`, `ALERT_ZONE` | when it goes out: 7 in `Africa/Cairo` by default |
| `PUBLIC_URL` | the site's address, for the links |

Run `python run.py alerts` hourly from the host's scheduler (it sends each person once a day,
however often it runs). Without a scheduler, the first page opened after the hour sends them;
`ALERTS_ON_REQUEST=off` stops that.

**MarineTwin alarm e-mails** use the same mail server. Each person chooses, on an asset's
Alarms tab, to get its alarms (critical only, or warning and critical); nobody is signed up by
default. An e-mail goes out as soon as a logger's readings or a CSV import open an alarm or make
one worse, again every `MARINE_REMIND_HOURS` (4) while a critical one is not acknowledged (three
times at most), and once it closes. Simulated sensors never raise one; alarms from the fake logger
or the demonstration berth say "Test data" in the subject. Run `python run.py marine-alarms`
every 15 minutes or hourly so reminders go out with nobody on the site; without a scheduler the
first page opened after a quarter of an hour sends them.

On a PythonAnywhere free account only Gmail's SMTP server can be reached (`SMTP_HOST=smtp.gmail.com`,
port 587, an app password as `SMTP_PASSWORD`), and new free accounts have no scheduled tasks; a
paid account can use any server, such as `smtp.office365.com`.

### Minutes of meeting

The **Minutes** tab keeps the meeting record and the action register in one place.

- **Attendance list** — people are added once, with their organisation, role and trade.
  Every later meeting shows them as tick boxes: invited, and present. Whoever is not ticked
  present appears as apologies on the minutes.
- **A meeting** carries its reference, subject, date, time, location, who chaired it and when
  the next one is. Adding one invites everyone currently on the list.
- **An item** carries the subject, the discussion, **what was agreed**, its **owner**, its
  **trades**, **what it affects**, its action date, and whether it is **open or closed**. Time
  and cost are offered out of the box; anything else the practice minutes — *Schedule*,
  *Design progress*, *Dredging limits* — is added on the **Setup** tab and is on the list from
  then on, without anybody touching the code. Closing one stamps the date it closed. What was agreed
  and what was discussed are full writing boxes, so a long agreement can be read back
  before it is saved.
- **The owner is a party, not a person**: PM, Client, MR, ST, GE, WE, EL or PMC. People move
  on and off a project while the responsibility stays where it is, and the minutes read the
  same however the team changes.
- **An item can sit with several trades at once** — tick as many as it bears on. It then
  answers a filter on any one of them.
- **Item numbers are positions, not typing.** The first item in MOM-04 is 4.1, the second
  4.2, and so on. Two items cannot share a number, and the ▲ ▼ buttons on the meeting page
  swap an item with its neighbour and renumber both. Deleting an item closes the gap;
  moving one to another meeting renumbers the meeting it left and the one it joined;
  renaming MOM-04 to MOM-07 renumbers its items to 7.1, 7.2, ...
- **The short fields are changed by clicking them.** Owner, trades, what an item affects
  and its action date are edited in the row: click the value, change it, and it saves on
  the spot — no page reload, and nothing else on the item is touched. The status badge
  follows the date it now carries.
- **Edit is for the writing.** It opens the subject, the agreement and the discussion under
  the item, without reloading the page or losing your position in the list.
- With JavaScript switched off both are ordinary links that open the item's full form on
  the server, and each control has its own Save button.
- **Filters**: open, overdue, affects time, affects cost, closed, or everything — combined
  with a keyword search across the subject, discussion, agreement, owner and meeting, and
  with filters by **owner**, **trade**, **meeting** and a **date range**. Every column sorts.
- **Next-meeting agenda** — every item still open, grouped by who owns it. That is the sheet
  to walk into the next meeting with.

Each of those three screens exports to **Word** (`.docx`) and prints to PDF, and each carries
the project number and name at the top. The Word file is written by `app/word.py` using the
standard library alone, so nothing extra has to be installed for it.

### The programme

The **Schedule** tab is the plan, not a reading of progress — late and behind plan sit on
Progress and the Dashboard, where they belong.

- **Every deliverable, in WBS order**, with its start, its duration in calendar days and its
  finish. A switch at the top says which way round you enter them: **start + duration**, and
  the finish follows; or **start and finish**, and the duration follows. Click any of the
  three and change it in the row.
- **The whole programme exports to Excel and imports back.** The workbook is one Schedule
  sheet — WBS, deliverable, start, duration, finish and section — with the column the plan
  works out for itself shaded, so it is clear which two of the three to fill in. Edit the
  dates in Excel, import it, and every deliverable named by WBS is moved to what the sheet
  says; anything that pushes work later takes its dependants with it. A row naming a WBS
  that is not in the project is reported rather than silently dropped.
- **The Gantt.** A band of months across the top says where in the programme you are looking.
  A bar per line runs from start to submission with progress shown inside it, and the
  **submission** itself is a green star. A line on the design workflow also carries its
  **IDC** as a red circle and its **Code A** as a red star; a line tracked as a plain
  percentage — a meeting, a milestone, a transmittal — has neither, because neither happens
  to it. Today is a dashed vertical line, and a legend names every mark. **Hover any row** —
  the bar or the WBS number beside it — and it says what the line is: its full name, its
  section, its dates, its duration, its float, how far it has got, and whether anything is
  holding its start back.
- **The charts come first, the tables fold away underneath.** Each chart carries a *For
  details click here* toggle that opens the table below it. Your browser remembers which you
  left open, a form always brings its own panel back open when it saves, and everything is
  opened for printing whatever state it was left in.
- **Rework.** A submission comes back as **Code A** (approved), **Code B** or **Code C**.
  B and C raise a revision, and each resubmission draws its own amber bar underneath the
  line, running from the day the comments landed to the new date and labelled with the code
  that caused it — so rework shows on the programme at the size it actually cost.
- **Dependencies**, in all four kinds — **finish → start**, **start → start**,
  **finish → finish** and **start → finish**. Each takes a lag in days, and the lag **may be
  negative**: "start a week before the survey ends" is finish → start with a lag of -7, which
  is how overlap between two pieces of work is written down. The lag and the kind are both
  changed by clicking them in the row, and so are **both ends of the link** — the deliverable
  and what it waits for — so a link put on the wrong line is moved where it belongs instead
  of being removed and made again. Move a line and everything that depends on it is
  pushed out with it — only ever later, since bringing work forward frees float rather than
  dragging the programme back. A link that would make the programme depend on itself, one
  onto a pair already linked, or one onto a deliverable from another project, is refused
  with the reason said in place — the row goes back to what it was and nothing is lost.
- The dependencies **export to Excel and import back**. Deliverables are named by WBS, the
  workbook lists them on a second sheet to copy from, and importing replaces the lot with
  what the sheet says. A row naming a WBS that does not exist, or one that would make the
  programme loop, is reported rather than silently dropped.
- **The critical path** is shown as a path: an unbroken run of activities from the first line
  of the work to the last, in the order it happens, in a card of its own above the Gantt —
  each step with its dates, its duration, and how much slack sits inside the run at that
  point. Click a step to open that deliverable.
- It is **traced**, not read off the float. A forward pass gives the earliest each line could
  run and a backward pass the latest it could run without moving the finish, and the
  difference is its float; but the path itself is followed back from the last sequenced line
  to finish, through whatever each line waits on, until nothing precedes it. Reading it off
  the float alone breaks: one deliverable nobody has linked yet, running past the end of the
  chain, hands every line on that chain float it does not have and the whole path goes grey —
  while the work that actually sets the end date has not moved at all. The finish the backward
  pass measures against is the end of the *sequenced* work, and a line with no logic at all is
  its own deadline: no float, and never critical.
- **Float is counted in the team's working days**, the same as a duration — a Monday-to-Friday
  line with one day of slack reads 1, not the 3 that counting the weekend would give.
- A second path of the same length carries no float either, so it is marked critical too; only
  one run can be traced, and that is the one the card lists.
- **The network** below the plan draws who waits for whom as boxes laid out in the order the
  work runs. A box is a WBS number — hover it for the deliverable, its dates and its float —
  so a long programme stays readable. A link leaves the left-hand edge of a box when it waits
  on that line's *start* and the right-hand edge when it waits on its *finish*, and a
  start-to-start link is drawn dashed. The critical run is red. **Drag any box** to move it
  and the arrows follow; it stays where you put it.
- **The diagram is where links are made and unmade.** Drag from the small plug on a box's
  right edge onto another box and that line now waits for this one; click a line and it is
  gone. Both land where they stand — the dates, the float, the bars, the tiles and the count
  of paths all follow without the page reloading.
- **Click a deliverable** and it opens in a panel beside the plan: its start, its duration in
  working days, its submission, its team, its float, its status, anything holding its start
  back, and both sides of its dependencies — what it waits for and what waits on it. Every
  one of those is editable in the panel, and a change there is a change on the schedule. The
  link behind it is a real link to the deliverable's own page, so it works with JavaScript
  off too.
- **Simplify** untangles the picture once the links are all in. It lays the diagram out in
  layers — columns stay exactly as they are, since they say the order the work runs in — and
  sweeps up and down them putting each box at the median of what it joins in the column
  beside it, keeping the best arrangement it finds. A link that skips columns gets a stand-in
  box in each one it passes, so a long line sailing over the picture is counted properly
  rather than as crossing nothing. It reports what it managed: *"Simplified — crossing lines
  down from 9 to 0."* The result is written down as the boxes' positions, so you can nudge
  one by hand from there, and **Tidy up** forgets the lot and returns to the automatic
  layout.
- **The end of every path is blue**, and the diagram says how many unique paths run through
  it — a route being a run from a line nothing precedes to a line nothing waits on. The
  count is worked out along the topological order rather than by walking every route, so a
  large network costs one pass.
- A line that **cannot start where it is drawn** says so, and says why: the hint names the
  link holding it back and does the arithmetic out loud — *"1.2 finishes on 30/09/2026.
  Finish → finish with a lag of 40 days puts this line's finish at 09/11/2026, and at 16
  days long that means starting on 25/10/2026."* Finish → finish and start → finish are the
  two that surprise people: they fix the finish, never mentioning the start, but a line of a
  fixed length can only meet a later finish by starting later.

### Teams, working weeks and holidays

A programme drawn in calendar days says a deliverable ran over a weekend nobody worked, and
then reads as behind on the Monday. **Setup → Teams and their working days** fixes that.

- A **team** is a working week plus its holidays. **Monday to Friday**, **Sunday to
  Thursday**, Monday to Saturday and every day are offered by name; any other week is set day
  by day with the seven tick boxes.
- A **holiday** belongs to one team or to everybody. A team is kept by one **office**, and a
  deliverable is planned against **whichever offices its trades belong to** — the split on the
  line decides it, so a deliverable that is 60% Marine and 40% Geotechnical is worked by
  whichever of Beirut and Cairo those trades sit in. Nothing is chosen line by line, and a
  trade with no office named follows the project's default team.
- **Durations, lags and the workflow step offsets are counted in that team's working days.**
  Five days from a Monday finishes on the Friday for Beirut and on the following Sunday for
  Cairo, and a holiday in the middle pushes both out by a day.
- **A date that lands on a day off is moved to the next day the team is in.** A start on a
  public holiday is not a start, and nothing is submitted on a day nobody is working.
- **Planned progress runs on working days too**, so a line does not read as behind on a
  Monday morning because the plan moved on over a weekend the team was not there.
- **Holidays in the week before a submission are flagged** on the schedule, on the
  deliverable's panel, and counted in a tile of their own — with whose holiday it is, because
  a day everybody is off is worth knowing about earlier than one only one team takes.

Every project starts with a single **Every day** team, so nothing moves until somebody says a
team keeps a shorter week. Moving a trade to another office keeps its lines' dates and
re-reads their durations in the days that office actually works — a 30-day span becomes 22
working days, and it is that number the next edit works in. Where two offices share a line and
one of them is on holiday in the run-up to a submission, the Schedule says so on the line
itself.

### Squeezing a run of the programme

Four months of work has to be done in three. **Schedule → Squeeze a run** takes the first and
last deliverable of the run, the date it starts and the date it has to be finished by, and
works out the single **ratio** every duration is multiplied by to land the last Code A on that
date — the same proportion applied to everything, so a 43-day task becomes 32 rather than
being crushed into 3 while a 5-day one is untouched.

- **Whole days only.** The rounding gives its spare days to the shorter lines first, so
  nothing disappears and the total still lands where it was asked to.
- **Nothing moves until Apply.** The proposal lists every line, what it was and what it
  becomes, and the run's new finish. Cancel leaves it alone.
- **Lines can be held out.** Tick a line and it keeps its duration; the ratio is re-solved
  around it, so the rest carry the whole compression.
- **Recurring meetings follow the run.** Eight fortnightly meetings over four months become
  six over three and twelve over six, renumbered from one with no gaps.
- **It can be put back.** Every squeeze takes a snapshot first, listed underneath, so the
  four-month programme is one press away — and asking for a *later* date extends the run by
  the same arithmetic instead of compressing it.

### Nothing needs refreshing

Everything you change saves where you change it and redraws in place: a status, a percentage,
a date, a duration, an owner, a trade. Nothing reloads the page.

Each project page also checks the server every fifteen seconds for a short token that moves
whenever anything on the project changes, and quietly redraws itself when it does — so two
people working at once see each other's edits. The check pauses while the tab is in the
background, and while anything is being edited, so nobody's typing is ever pulled out from
under them. The counter behind it is kept by triggers inside the database, which is what
makes it exact: no write can forget to move it, and two changes in the same second cannot be
mistaken for one.

### How progress is measured

Every deliverable has a **start date** and a **submission date** (type either the date or a
number of days from NTP — the form takes both). Progress is reported by moving the line
through the **design workflow**:

| Status | Worth | Planned |
|---|---|---|
| Design started | 10% | on the start date |
| IDC provided | 40% | 5 days **before** submission |
| Comments addressed | 60% | 2 days **before** submission |
| Submitted to client | 80% | on the submission date |
| Code A received | 100% | 14 days **after** submission |

**Every number in that table is editable** on the Setup sheet — the percentages, whether a
step hangs off the start or the submission date, and the day offset. You can add and remove
steps too.

A submission cycle moves in **steps**, not smoothly, and the planned figure follows: it reads
the percentage of the **last step whose date has passed**. So a workflow line's planned
progress only ever shows 0, 10, 40, 60, 80 or 100 — never a value in between. It sits at 40%
from the IDC date until the comments date, then jumps to 60%.

Lines that are not design submissions — meetings, milestones — are tracked as a **simple
percentage** you type, **pro rata by time** between the two dates, or stepping 0% → 100% on
the date when both are the same. The seeded project sets the meetings this way automatically,
from the "(milestone)" marker the workbook already carries. You can switch any line between
the two on the Setup sheet.

```
weight %         = weight points / total weight points        (always totals 100%)
earned progress  = weight % x actual % complete
variance         = earned - planned
```

Weights are entered as **points**, not percentages, so adding a line dilutes the others
instead of pushing the total past 100%.

### Resubmissions

A deliverable that is submitted but does not come back with a Code A is not simply "late" —
it goes round again. On the Progress tab, **Comments** on a submitted line records that:

- the **revision** goes up by one (Rev 1, Rev 2, …);
- the line drops back to the step you nominate (default **Comments addressed**, 60%), so
  earned progress falls to reflect the rework, and the drop shows in the period report;
- a **new submission date** is set — either the one you type, or the comments date plus the
  project's **rework days** (default 7);
- every downstream planned date moves with it, so the schedule and the S-curve follow;
- the cycle is written to the deliverable's **history**, with the outcome of each revision.

### Once it is with the client, it is not ours to be late on

A deliverable that has been **submitted and is waiting for the Code A** is issued. The work
is done and out of the door, and how long the client takes over the review is the client's
business — holding a team to a date only the client controls is how a progress report stops
being read. So a submitted line:

- reads **With client**, in green, whatever the calendar says;
- is **not late and not behind plan**, and is out of both counts;
- is never asked for work on the Task List — it appears once under *Coming back*, and never
  under *Carrying on*, because there is nothing to carry on with.

That is not the same as pretending nothing is wrong. The Dashboard counts **how many are
with the client**, how many are **past their Code A date**, and the **longest wait** — a
project with fifteen submissions sitting unanswered has a problem, even though none of them
is anybody here's fault. The badge names the day it went out and how long they have had it,
and says *chase the Code A* once the review time is up. **Progress → With client** filters
to exactly that list.

A **Code B or C** hands it back: the status drops below submitted, the line is ours again
from that moment, and it can be late again like anything else.

A project has a **maximum revisions** setting (default 10). A deliverable that reaches it is
flagged for escalation on the schedule and cannot be pushed further without raising the
limit — so a line stuck at Rev 10 is visible rather than quietly cycling.

### The document register: what actually gets handed over

A deliverable is a line on a programme. It is not a thing anybody hands over. What gets handed
over is a report, a set of drawings, a specification, a bill of quantities — and those are what
carry numbers, go out on transmittals and come back with comments. The **Submittals** tab is
that list.

**What a deliverable is made of.** A design package is not one document, its parts are not
worth the same, and no two deliverables hand over the same things. So each one is defined for
itself — and the best way to define it is to **count**:

    six drawings    one report    two specifications

What each is worth then works itself out. On Setup every kind carries **what one costs**: a
drawing is 35 hours, a report 120, a specification 20. Six drawings is 210 hours against 120
for the report and 40 for the specifications, so the mix is 57% drawings, 32% report, 11%
specifications — arithmetic, not a number somebody argued into a cell.

    weight of a kind = how many × what one costs, over the whole package

Counting is the way in because it is the thing a lead actually knows. The percentage boxes are
still there for a package nobody has counted yet — type them and they are scaled to 100 — but
give a count and the percentage goes read-only, because there is no longer anything to type.

A project-wide default covers every line that has not been given a shape of its own, and any
deliverable overrides it: the one that is only a bill of quantities says so on its own row, and
the general arrangement package next to it is forty drawings and nothing else.

**The grid.** Under *By deliverable* every line has a column per kind — RPT, DWG, SPC, BOQ,
MOM, CAL, DOC — with its share in the cell. Type one and it saves itself, no reload, and
**nothing else in the row moves**. The **Total** column adds the row up and turns red when it is
not 100.

Scaling the other cells to hold the row at 100 was tried first and is worse than the problem it
solves: correcting the drawings moves the report, so correcting the report moves the drawings
back, and a row of three figures can never be settled. Whoever is typing knows what the numbers
should be. The page's job is to keep what they typed and say plainly when the row does not add
up — not to argue with them a cell at a time.

A row that is off 100 still costs correctly: the shares are read as proportions when hours are
divided, so a typo never quietly leaves part of a line uncosted. The red is a "check this", not
a broken calculation.

Two more things. Zeroing the last of them leaves no mix at all, which is how a line is handed
back to the project's shape. And a typed percentage clears that line's counts: somebody typing
50 against the report is overriding the arithmetic, and a count left behind saying otherwise
would only have the page argue with itself. Click the WBS to go back to counting.

**Expected against issued.** The same standard that weighs a package says how many to expect.
Ten drawings expected, seven issued, 290 hours booked to them:

    41 hours a drawing, against a standard of 35

Which is the number worth arguing about before the next package is priced. The tab shows it per
kind for the project and for any single deliverable — expected, raised, issued, still to raise,
what one should cost and what one really did. A deliverable still being drawn does not drag the
figure down: the comparison is on what has gone out, because a drawing still in progress has
not finished costing what it is going to cost.

**Only the lines that actually submit something.** The register covers the deliverables
tracked on the **workflow** and no others. A progress meeting, a mobilisation, a stretch of
coordination — real lines with real hours against them, but nothing goes out on a transmittal
at the end of one. Counting them would put dozens of phantom packages into every total, and a
register whose totals nobody believes is a register nobody opens.

**And not every workflow line submits either.** A survey interpretation, a set of calculations
that ends up inside somebody else's report: real design work that feeds a package rather than
being one. Set the line to **feeds** in the grid and its hours go to whatever depends on it:

    1.1 feeds 1.2 and 1.3  →  45 h out, 44% to 1.2, 56% to 1.3

Split by the successors' weight where it feeds more than one, evenly where nobody weighted
them, and followed through where it feeds another feeder. Nothing goes missing on the way, and
a line set to feed with nothing depending on it says so and keeps its own hours — because the
counts below rest on every hour in the budget landing on some deliverable.

**The counts come off the whole budget.** Not the ceiling after the 12% margin, not what is
left after the comments reserve — the fee as it was won. A project does not produce fewer
drawings because part of the money is being held back. What a document is *allowed* to spend
still comes off the plan: those are different questions and they are answered from different
numbers. And the expected counts **filter by trade**, because the count splits the way the
hours behind it do — forty drawings across the project, of which Marine owes twelve.

**A kind's share divides across its documents.** One design basis is one report and all of it.
A general arrangement package is forty drawings, and the 60% splits between them — evenly by
default, because forty drawings of unknown difficulty are best assumed equal. Where one of a
set is plainly more work than the rest, **how big** says so: every document sits at 1 and takes
an equal share, and one at 2 takes twice what each of the others does.

**A document's share divides across the trades issuing it.** This is the part a programme
cannot tell you. A design basis report is written by every discipline at once — one document,
four trades — while a dredging drawing is Marine's alone. Tick the trades on the document and
give each a percentage; leave them all clear and it is split exactly the way its deliverable
is, which is the usual answer.

Multiply those three and every drawing in the register has hours against it:

    a document's hours = its deliverable's hours
                       × its kind's share of the line
                       × its own share of its kind
                       × each trade's share of it

The register **spends what the resource plan allows** — it never invents more, so a line's
documents can never be worth more than the line.

**Numbers are produced, not typed.** Set a convention on Setup:

    {project}-{trade}-{kind}-{seq:4}     →     L26100-MARINE-DWG-0001

and the register fills it in as you choose the deliverable and the kind, *before* you press the
button — which is the whole point of having a convention. The tokens are `{project}`,
`{client}`, `{section}`, `{wbs}`, `{trade}`, `{kind}`, `{year}`, `{yy}`, `{rev}` and `{seq}`
(write `{seq:4}` for `0001`). The running number counts what already exists **under the same
prefix**, so a convention that groups by trade numbers each trade from one without anybody
maintaining a counter, and changing the convention later does not renumber history. A document
several trades share has no `{trade}` in its number — that is the honest answer rather than
picking the biggest share. Once a document is **issued its number stops being ours to change**:
somebody else is holding it.

The **kinds** themselves — report, drawings, specifications, bill of quantities, method of
measurement, calculations — are a list on Setup, with the code each one puts in a number and
what one of them costs in hours. Add whatever this office issues.

**And then the actual cost.** Book hours against a document on **Finance** rather than against
the line, and a deliverable's cost stops being an estimate: it is the sum of what its documents
took. The register shows, per document and per deliverable, what is allowed, what has been
raised against it and what it has cost. A deliverable whose mix asks for drawings with no
drawings raised is flagged, because those hours cannot be costed a drawing at a time until the
drawings exist.

Every column sorts, the register filters by kind, deliverable and whether it has gone out, and
Carmen can read all of it — *"what have we issued on 3.1?"*, *"how many drawings are still to
go?"*, *"are our drawings costing what we said they would?"*

### Resources planning: how many engineers, in which week

A budget in hours says what a trade may spend. It does not say *when*, and "when" is the only
part anybody can act on — a team leader deciding on a Thursday whether to put two people or
five on the marine drawings next week is not helped by a number for the whole project. The
**Resources** tab turns the budget into a week-by-week plan, in four steps.

**A target margin comes off the top.** Set **Target margin** to 12% on Setup and every trade
is planned against 88% of its budget. The gap is what the project is trying to earn, and
planning to the whole budget is planning to make nothing.

**Each trade's ceiling is split across the deliverables it carries** — in proportion to how
much of the project each one is and how much of it that trade holds:

    a deliverable's share = its weight × the trade's share of it

so a line that is 6% of the project and 60% yours is worth twice one that is 6% and 30%. A
trade allocated to nothing keeps its hours rather than having them spread over lines it does
not work on, and the tab names it rather than quietly dropping them.

**The hours rise towards the submission.** This is the whole difference between a plan
somebody can staff and a flat average. A deliverable on the design workflow earns 10% at the
start, 40% by the IDC, 60% when comments are addressed, 80% at submission — bigger jumps over
shorter stretches as the issue date approaches, which is the shape of the work: two people
scoping in week one, six drawing in the fortnight before it goes out.

But value earned is not effort spent, and a profile that follows the percentages alone puts
sixty per cent of the hours into the last five days, which no team has ever worked. So the
profile sits between the two: a little over half of it follows the value curve and the rest is
flat across the working days. It rises, by two or three times from the first stretch to the
last, without asking for the impossible. A line tracked as a plain percentage — a meeting, a
milestone, a transmittal — has no steps, so it comes out flat, which is what actually happens.

**Nothing after the submission earns hours.** The last 20% of a design workflow is the client
reading it. That is their fortnight, not ours, so the effort is spread over the part of the
curve this office works.

**Hours become people** by dividing by **Hours per week** on Setup — one engineer's week, a
setting rather than a constant, because a 40-hour week and a 45-hour week are different
answers to "how many do I need". This is counted **trade by trade and then added up**, not
worked out once from the week's total: three trades each wanting four tenths of a person is
three people on the rota, because they are three different people from three different teams.

**And the figure can be typed over.** Each cell starts where the arithmetic puts it. Set a
week's Marine column to 2 and it saves as you type, with no reload — the total beside it moves
with it, because the total is the sum of its trades. The **hours never move**: deciding to run
a week with two people is a decision about who is available, not about what the work is worth,
so what changes is what each of those two is carrying, which the cell says on hover. Clear the
box to go back to the plan's own figure.

### The comments reserve, and what finishing cleanly earns you

The design workflow says a deliverable is 80% done when it is submitted and 100% when the Code
A arrives, which reads as though the fortnight in between costs nothing. It does not: comments
come back and somebody answers them. So **Comments reserve** on Setup — 15% to begin with — is
held out of every workflow line's ceiling at the start, and only the rest is planned into the
weeks. A line tracked as a plain percentage has no client review to answer, so it holds
nothing.

That reserve is settled when the client answers:

- **Code A first time** — the line never needed it. The hours are **released**: a real saving,
  earned by getting something out right first time.
- **Code B or C** — the line did need it, and the reserve is what paid for the rework. Those
  hours stay with the line that spent them.
- **Finalised** — either way, the line is finished with. Nothing further is added to it and
  nothing taken from it.

Press **Redistribute the savings** and each trade's released hours go back into **that trade's
own open deliverables**, in proportion to what each is already carrying. Never across trades:
Marine finishing cleanly is Marine's slack, and handing it to Geotechnical would tell the team
that did the careful work that it bought somebody else the room. The notes on the tab say
which finished lines paid for it — so a bigger ceiling on next month's drawings can be traced
back to the ones that went out right first time. Leave it off and the released hours simply
read as a saving.

What is on the tab:

- **the ceiling** — the budget, the margin held back, and what is left to plan with;
- **the reserve** — what is held for comments, what a clean Code A released, and what the
  rework actually spent;
- **savings from finishing cleanly** — which trade gained what, and which finished lines
  earned it;
- **planned hours against spent hours**, both cumulative, week by week, with the faint bars
  showing what each week itself wants and took. Booked running above planned is the early
  warning the CPI gives late. The same chart is on the **Dashboard**;
- **engineers per week** — the plan in bodies, which is the one somebody builds a rota from;
- **by trade** — budget, margin, ceiling, reserve, planned, booked, what is left, and the peak
  and average headcount;
- **week by week** — the rota itself, **a column per trade**: the hours it wants and the
  engineers that is, each of them editable;
- **ceiling per deliverable** — why a line is worth what it is worth, **a column per trade**,
  with the reserve each line is holding, released or spent.

**Every column on both tables sorts**, either way, including the trade columns — so "which
week is Marine busiest" and "which lines is Geotechnical carrying" are one click each. The two
tables sort independently.

Everything follows from the programme and three numbers on Setup — the target margin, the
comments reserve and the working week — so changing any of them moves every figure on the tab.
Carmen can read the plan too, savings and all — *"how many engineers do I need in the next
four weeks?"*, *"what did we save by finishing cleanly?"* — and can set any of the three, or
turn redistribution on.

### Sorting

The progress and schedule tables sort on any column — WBS, deliverable, section, weight,
dates, planned, actual, variance, status, revision. Click a heading to sort, click it again
to reverse. WBS sorts naturally, so 1.9 comes before 1.10.

On the progress tab, sorting by anything other than WBS folds the sections away into one
ranked list — which is what you want when the question is "what is furthest behind?" Sorting
by WBS brings the sections back.

### Dates

Every date reads and is typed as **dd/mm/yyyy** — 1 September is `01/09/2026`. Clicking a
date field opens a **calendar** to pick from; it is drawn by the app itself rather than being
the browser's own picker, because a native one follows the machine's locale, which is why
1 September could show as `09/01`. Whatever is picked is written back as dd/mm/yyyy on every
machine. The field is still an ordinary text box, so typing works too, and it is forgiving:
`01/09/2026`, `1/9/26`, `01-09-2026` and `2026-09-01` are all understood.

Each deliverable is split across **trades** (disciplines). A trade's percent complete is
measured against its own share of the scope, which is what drives budget control:

```
earned hours = trade budget x trade % complete
CPI          = earned hours / hours booked
forecast     = budget / CPI          variance at completion = budget - forecast
```

### The setup sheet is locked

Setup holds the basis of every figure in the project, so the whole page is **read-only until
you unlock it**. The starting password is **2026**, and it can be changed on the page itself.

This is a guard against accidental edits, the way a protected spreadsheet is — not a security
boundary. Anyone with manager access to the project can be given the password; what really
controls who can change a project is the **role** (see Access model below).

### Saving the setup

The whole Setup sheet is one form: project settings, the workflow, trades, sections and every
deliverable, including each line's trade split. **Save all changes** in the bar at the foot of
the page writes the lot in a single transaction. If any trade split does not total 100%, the
save is rejected and nothing at all is written, so the sheet can never end up half saved.

### Setup ↔ Excel

**Export to Excel** writes the whole setup to one workbook: project settings, the workflow,
trades, sections, and every deliverable with its weight, dates and trade split. Edit it in
Excel and **Import from Excel** brings it back.

- Deliverables are matched on **WBS**, so a line keeps its identity, its history and its
  booked hours across a round trip. A row deleted from the workbook is deleted from the
  project.
- **Status and Revision are exported for reference but never read back.** Progress belongs to
  the app; importing a workbook exported last week must not revert what was reported since.
- The file is checked in full before anything is written — a trade split that does not total
  100%, or a row with no date, is rejected and the project is left exactly as it was.

### How planned progress relates to the source workbook

The original control workbook derived planned progress from a linear ramp over *elapsed
months*. This app derives it from the workflow's *step dates*, which is a different — and for
design submissions, more truthful — model: at the 2026-09-01 cut-off the seeded project reads
2.03% planned rather than the workbook's 1.76%. Earned progress, the weights and the per-trade
figures are unchanged.

The workbook's elapsed-time quirk (it measures `data date - NTP + 1`, contradicting its own
"month 0 = NTP" note) now only affects the headline "months elapsed" figure. It remains a
per-project setting under **Setup → Elapsed time convention**.

### Carmen

The project assistant, on her own tab and in the corner of every other one. She
runs on **Claude Opus 5**, through Anthropic's own Python SDK.

**What she can do.** She reads where the project stands, any deliverable and what
it waits on, what moved between two dates, what this week needs, either register
(including as at a past date), and hours by trade. She changes progress, dates,
dependencies, holidays and actions — and the **setup sheet** too: trades and
their offices, sections, the workflow steps, teams, the deliverables themselves
and their trade splits, including giving one trade a share of **every** line at
once. She books hours, returns comments, and squeezes a run of the programme. She
builds a **PowerPoint of the work done between two dates**, and Word minutes on
the practice's template.

**The presentation.** Fourteen or so slides in three acts, with a dark cover, a
dark divider in front of each act and a dark closing — where the project stands,
what the period did, what needs attention, what happens next. Every slide carries
something *drawn*: a half-ring dial of earned against planned, the **S-curve** of
planned against earned with today marked on it, horizontal bars for the biggest
movers and for what is late, and a strip of dated bars for the critical path. The
charts are shapes rather than a native chart part — a native one needs an embedded
workbook and a second schema to get wrong, and a line drawn as a path is the same
picture, renders identically in PowerPoint, Keynote, Google Slides and
LibreOffice, and cannot corrupt the file. Nothing about it is written by the
model: she picks the two dates, and the deck is built from the same figures the
tabs draw.

**She minutes a meeting.** Type up what was said — a paragraph, however it comes
out — and say *minute this*. She reads the prose and writes the register:
the meeting, who was there, and the items, each with a subject, the discussion,
the agreed action, an owner from the party codes, what it affects and an action
date where one was given. The **numbers are never hers** — an item's number is
its position, set when it lands in the meeting, so it cannot collide and cannot
be typed wrong. Afterwards, *"correct 3.1, the owner is MR"* changes that one
field and leaves the agreement somebody spent ten minutes wording alone.

**She takes you places.** *"Take me to the schedule"* opens the schedule; *"print
the budget as a PDF"* opens that tab's print dialog. That is the difference
between an assistant and a search box.

**Files go both ways.** Attach up to four — a client's letter, a drawing
register, a programme, a photograph — and she answers from what is in them. A PDF
or a picture goes to the model as it is; a Word, PowerPoint or spreadsheet is
read here and its words go up, because the API takes neither. What you attach is
kept with the conversation and can be opened again from it. The other way, *"send
me the action register as a Word document"* hands back the file itself — minutes
as Word or as the compiled PDF, the register, the agenda, the programme or the
setup sheet as a spreadsheet, or a presentation.

**She keeps the conversation.** Every thread is listed down the left, named after
what was asked, and reopening one brings back what was said rather than an empty
box — so a question picked up on Thursday does not start again from nothing.
Renaming and deleting are on the thread itself.

**A table she writes is drawn as a table.** She answers in plain text with a
little Markdown in it, because that is what a model writes when asked for a list
of deliverables and their dates; pipes and dashes on a screen are unreadable, and
the whole point of a table is that the columns line up. The conversion happens
once, on the server, so an answer read live and the same answer read back next
week look the same.

**Every document is kept.** A deck built last Tuesday is not the deck those
dates build today — the project has moved — so *"let me see the presentation Ola
sent the client"* can only be answered by keeping Ola's copy. Every export from
every tab (minutes as Word or PDF, the register, the agenda, the programme, the
dependencies, the setup sheet, a presentation) is kept **as the bytes that went
out**, with who asked for it and when, listed on her tab and openable again by
anybody who can see the project. The most recent sixty per project are kept.

**Workbooks go both ways.** She hands back the programme, the dependencies or the
setup sheet as Excel; edit one and attach it back, and she reads it, says what it
holds and what importing it would change, and stages the import. Importing the
setup sheet replaces the deliverable list, so she says that before she stages it —
and it still takes an unlocked Setup tab to apply, the same as pressing Import
there by hand.

**What she costs stays flat.** Four things, none of which show on the screen
except as a figure nobody has to act on:

* The **standing prompt and the tool catalogue** are marked to be kept between
  turns. They are the same every time and together they are most of what goes up,
  so after the first question they are charged at a tenth.
* **A long conversation costs what a short one does.** The recent turns go back
  word for word; everything before them goes as one short note listing what was
  asked. The note is built here rather than by asking the model to write one, and
  the fiftieth question costs about what the fourth did.
* **A question asked again is not asked again.** The figures come from the
  project, so if nothing on the project has changed since — the same counter the
  live refresh reads — she hands back what she said last time, instantly and for
  nothing. Anything that staged a change, produced a file or went wrong is always
  worked out afresh, and so is anything asked mid-conversation or with a file
  attached. *Forget the kept answers* on her tab throws them away.
* **And it is counted.** Her tab says how many questions, how many tokens in and
  out, what share of the input was read back out of the cache rather than sent
  again, and how many questions were answered for nothing. In tokens, not money:
  the price per token depends on the model and changes, and a figure in dollars
  that is quietly wrong is worse than a count that is not.

**She is on every page.** The button in the bottom-right corner of any project
tab opens the same conversation in a smaller box — one initialiser in `app.js`
drives both, so there is no second chat to keep in step. Open it once and it
stays open as you move around; the launcher hides itself while it is, so nothing
underneath is ever covered by two things at once.

**The minutes come off a template you can edit.** The issued layout is written in
code, which is fine until the practice moves a column — and then it is a change
to the software, made by somebody who is not in the room. So **Setup → Minutes
template** hands you the form as a `.docx` with `{{placeholders}}` in it: change
anything in Word — fonts, colours, the letterhead, the signature block — upload
it back, and every Word export is built by filling it in. A table row carrying an
`item.` or `attendee.` placeholder is written once per item or per person, so one
row in the template becomes the whole table. The PDF is still drawn by the app on
the built-in layout: turning a `.docx` into a PDF needs Word, and there is none
on the server.

**Her picture** ships with the app, so a fresh install has her on it rather than
a placeholder. An installation that would rather use a different one puts a
`carmen.jpg` (or `.png`, or `.webp`) beside the database and that wins.

**Every conversation is written down** — the question, the answer, which tools
she read, how many changes she proposed and how many were applied — and the
day's transcript goes to Drive each night as a plain text file, one per day.
"Does it work" and "is anybody using it, and what for" are different questions,
and only the second one says whether it was worth building.

**Three rules make it safe to point at a live project:**

* **Reading runs; changing is staged.** A tool that would change something is
  not run. It comes back described in the words a person would use, the page
  lists it, and nothing happens until somebody presses **Apply**. A model can be
  confidently wrong about which deliverable "the design basis one" is, and that
  should cost a sentence to correct rather than a programme to unpick.
* **It cannot do more than you can.** Every tool goes through the same service
  function a form posts to, and applying takes the same role as editing the
  screen — so it is another way in, not another set of rules. Somebody who may
  read but not write is never offered the button.
* **It only ever sees one project.** The project id comes from the address bar,
  never from anything said in the chat, and the loop is bounded: six rounds and
  twelve staged changes at most.

**Connecting her.** An administrator pastes a key from `console.anthropic.com`
into *Carmen's API key* on the **Setup** tab — one place for the keys, and only
an administrator sees the card at all. **One key serves the whole installation** — it is not per person and not
per project, so setting it once means every administrator and every member on
every project is using it, and the usage on that Anthropic account is all of them
together. That is why only an administrator can set it. It is kept in the same
file beside the database as the Drive credentials, for the same reason: the
nightly backup uploads the database. `ANTHROPIC_API_KEY` and `ANTHROPIC_MODEL` in the
environment win over anything set on the page, and `ANTHROPIC_BASE_URL` points
her somewhere else entirely, which is how the browser test drives the whole
feature against a stand-in rather than a paid account.

**Effort** is on the same card: how hard she thinks before answering, from `low`
to `max`. `high` is the default; `low` is quicker and cheaper on a small
project; `max` is for when being right matters more than what it costs. She
thinks adaptively either way — Claude decides how much reasoning a question
actually needs, which is the right setting for work that is sometimes "what is
late" and sometimes "read these four paragraphs and turn them into a numbered
register".

**A dependency warning when installing `anthropic`.** pip may print a red
`ERROR: pip's dependency resolver…` about `httpcore 1.0.7 requires h11<0.15` while
still saying `Successfully installed anthropic-…`. That is a warning about a
*different*, older package already on the account, not about this one: the SDK
uses `httpx2`/`httpcore2`, which are separate packages from `httpx`/`httpcore`,
and nothing in this app touches the old ones. It is safe to ignore. The way to
stop seeing it at all — and the right way to run this on a shared host anyway —
is a virtualenv:

```bash
mkvirtualenv --python=/usr/bin/python3.13 project-control
pip install -r requirements.txt
```

then name that virtualenv on PythonAnywhere's **Web** tab and Reload. Which
brings up the failure worth knowing about: **`pip install` in a console installs
into whatever Python that console is using**, which is not necessarily the one
serving the web app. If it goes to the wrong one, Carmen's tab says the key is
set and every question fails. Press **Test the connection**: its first check is
whether the package is importable from the Python actually running the app, and
it names that Python's path when it is not.

**When every answer is a 403.** That is almost never the key. A 403 carrying
Anthropic's own message is Anthropic refusing the key or the account; a 403
carrying *nothing* never reached them at all — something between the server and
the internet refused it. On PythonAnywhere's free plan every outbound request
goes through a proxy that only allows listed sites, and neither
`api.anthropic.com` nor any other model provider is on it, so every request comes
back 403 with an empty body. **Changing provider does not fix this** — the block
is the host's, not the provider's. Press **Test the connection** on her tab: it checks
the package is installed for the right Python, then opens a TLS connection to
Anthropic, then tries the key and lists the models, and says which of the four
failed. **Ask her one question** beside it goes further and puts a real request
to the model — the badge only ever meant "a key is saved", and that is now what
it says. If it cannot open the connection, the fix is
a paid PythonAnywhere plan or a different host. Everything else in this app works
on the free plan.

**The presentation** is a real `.pptx`, written by `app/deck.py` with the
standard library — the same trick `word.py` uses, because a .pptx is a zip of
XML and adding a presentation library would be the first dependency that needs
compiling. Nine slides: where the project stands, what the period did, what
moved, by trade, what is behind, the critical path, what is next, and what is
open with the client. It is built from the same period report the Period tab
draws, so the deck and the screen can never say different things.

### Knowing what any of it means

Two things, from one source:

**A helper at the top of every tab.** It says what the tab is for, what to do on
it in the order you would actually do it, what is worth knowing, and the words
that appear on that page — hover one for its definition. Fold it away with one
click and the browser remembers, so somebody who knows the app stops seeing it
and somebody new never has to go looking.

**A How to use tab** holding the lot: every tab written out the same way, and a
searchable glossary of every term the app uses — weight, planned and earned
progress, variance, SPI and CPI, float and the critical path, FS/SS/FF/SF and
lag, working weeks and run-up holidays, Code A/B/C and revisions, the data date,
as-at readings, what the week is worth, EAC, the backup manifest. Where a number
is worked out rather than merely stored, the definition gives the arithmetic —
a figure nobody can reproduce is a figure nobody trusts. Search reads the
definitions as well as the headwords, so looking up "slack" finds Float.

Both are rendered from `app/guide.py`, so there is one place to change the
wording and no way for the strip and the page to drift apart. The tests check
that every tab a guide describes really exists, that every word a tab points at
is defined, and that no two tabs claim the same page.

### This week: one page to run the week from

The **Task List** tab opens on **This week** — everything the project wants of us between the
start of the week and the end of it, gathered into one list:

* **Going out** — packages due to be issued this week.
* **Coming back** — approvals due from the client.
* **Starting** — work that begins this week.
* **Carrying on** — the half a programme never shows. Nothing is due, nothing is submitted,
  and the days still have to go in. Each of these says where the line is meant to have got to
  by the *end of the week* rather than by today, so "carry on with it" becomes a number:
  *wants 40% by Friday — 15% to find*.
* **Actions** — items falling due, from the client's minutes and from our own list, side by
  side, because a week does not care which register a job was written in.

Anything already late follows you into every week until it is done, which is exactly when it
otherwise stops being noticed. The week is titled with what it is worth: each line's shortfall
weighted by how much of the project that line is, so a week reads as *0.84% of the project*
rather than as a busy-looking list. Deliverables on the critical path say so, and a submission
with holidays in its run-up carries the warning here too. Step back and forward a week at a
time; a Sunday-to-Thursday team gets a week that opens on Sunday, read off the project's own
working calendar rather than assumed.

**Nothing on the page is stored.** Every row is a *reading* of a deliverable or a minuted item
that already exists. Change progress here and it is the same record the Progress and Schedule
tabs show — no copy, no sync, nothing to disagree. Close an action here and it closes in the
register. Change either one anywhere else and this page redraws within a few seconds without a
refresh. That is the whole design: there is one copy of everything, which is the only way two
screens can never contradict each other.

**One button for the weekly meeting.** *Start the weekly meeting* opens this week's internal
meeting, dated and referenced from the week itself (`WK-2026-37`), with the roster ticked in.
Press it again and it opens the same one rather than making a second. Anything raised in that
meeting lands in the internal register and comes back onto this page the moment it falls due.

### The internal register, and where things stood on a date

Behind the week, the **Register** is the same record as the Minutes, kept for us instead of the
client. It is a task list: an item is open until it is done, then it is closed.
Everything the client register does, this one does — attendance, owners, trades, what an item
bears on, filters, search, sorting, the agenda for the next one, the Word export — because it
is the same kind of record kept for a different audience. Only which register an item belongs
to differs, and the two never show each other's items. An item raised inside a meeting takes
that meeting's register, so the two can never disagree.

**The issued document.** *Export Word* on a set of minutes produces the practice's
own template, not a generic table: the *Minutes of Meeting* letterhead across
every page, the logo and a *page n of m* along the bottom, the bordered details
grid with the attendance list under it and an asterisk against everybody who
actually attended, the *Items and Agreement* table under its two shaded header
rows, the attachment named underneath, and at the end two blocks — **Prepared
by** and **Reviewed & Accepted by** — each with a name, a rule to sign on and an
issue date. The signature is always a blank rule: a document that arrives with
somebody else's signature already on it is not signed. Purpose, preparer,
reviewer, issue date and attachment are fields on the meeting page, or things
Carmen can set for you.

**As at a date.** A client asking "where did this stand in March?" is not asking what is open
now. Put a date in the **As at** box on either register and it rewinds: items raised after that
date are gone, and anything closed since is shown as it was then — still open. A banner across
the top says plainly that this is not today, the tiles count the same day the table shows, and
the Word export says the date it was read at, so a document handed over cannot be mistaken for
the current position.

None of it needs a separate history to be trusted: it is read off the two dates the register
already keeps, the day an item was raised and the day it was closed. The **Closed on** date is
editable for exactly that reason — an item closed in January and ticked off in March was closed
in January, and the register should say so.

### Printing and PDF for management

**Progress**, **Schedule**, **Finance**, **Submittals**, **Resources**,
**Summarized Progress** and **Minutes** each carry a **Print / PDF**
button. It
opens your browser's print dialog, where "Save as PDF" is a destination on every current
browser — so there is no PDF library to install and nothing to keep up to date.

The printed page is not a screenshot of the screen: navigation, filters, buttons and the sort
arrows are dropped; the dark theme reverts to ink on white; a report header carries the project,
its code, the client, the report name and the data date; long tables break across pages without
splitting a row and repeat their headings on each page. A4 landscape is the default.

**One chart on its own.** The Schedule's two charts each carry their own button — **Print the
bar chart** and **Print the diagram**. Either one puts that chart on a sheet by itself: the
project header, the chart's title and its legend, the drawing at the full width of the page,
and nothing else — no tiles, no tables, and none of the marks that are only there to edit with,
like the plug you drag a new link from. It is the whole Gantt or the whole network as one PDF,
which is what goes into a monthly report or on a wall.

---

## Adding your own projects

1. **New project** on the portfolio page — set the code, client, NTP date and duration.
2. Add the **trades** that carry the budget, in hours. (15 man-months at 176 h/month = 2,640 h.)
3. **Unlock** the Setup sheet with the setup password (**2026** to begin with).
4. Add **sections** (your scope headings), then the **deliverables** under each one with
   their weight points and their start and submission dates.
5. Check the **design workflow** — the five steps and their offsets — and adjust it to how
   your submissions actually run.
6. Set each deliverable's **trade split** — it must total 100%.
7. Report progress on the **Progress** tab and book hours at the foot of the **Finance** tab.
8. Set the **target margin**, the **comments reserve** and the **hours per engineer per week**
   on Setup, and read the staffing plan those three numbers make on the **Resources** tab.
9. Set the **numbering convention** and the kinds of document you issue on Setup, then raise
   the documents themselves on the **Submittals** tab.

For a large scope, step 4 is far quicker in Excel: **Export to Excel**, fill in the
Deliverables sheet, and **Import from Excel**.

The Sibline Port project is loaded from `seed/sibline-port.json`, which was converted from
the control workbook — use it as a worked example of the shape of the data.

---

## Putting it online for the team

### Why GitHub Pages cannot host it

GitHub Pages serves **static files only** — HTML, CSS and images. Project Control is a Python
application with a shared database behind it, so there is nothing on Pages to run the code or
to store everyone's progress updates together. A `github.io` address can only ever be a front
door to the real thing.

That front door is included: `docs/index.html` is published to
**https://ahisham92.github.io/Project_Management/** by the *Landing page* workflow. Until you
give it an address it explains how to get the app running; once you paste the address into the
single `APP_URL` line at the top of that file, it becomes a button straight into the live app.

To turn Pages on: repository **Settings → Pages → Source: GitHub Actions**.

### Where it does run

Anything that executes Python and can keep a file between restarts. Three things matter
wherever you choose:

1. **A persistent disk.** The whole database is one SQLite file. Point `DATA_DIR` at a disk
   that survives restarts, or every deploy starts from an empty database.
2. **`SECRET_KEY` set on the host.** Without it a key is generated and kept in the data
   directory; if that directory is ephemeral, everyone is signed out on every restart.
   Generate one with `python -c "import secrets; print(secrets.token_hex(32))"`.
3. **HTTPS, with `HTTPS_ONLY=true`.** The session cookie is then marked `Secure`. Most hosts
   terminate TLS for you; on your own server put Caddy or nginx in front.

The repository ships the configuration for the common options, so there is little to write:

| Host | File | Notes |
|---|---|---|
| **PythonAnywhere** | `wsgi.py` | Free tier runs Flask with a persistent filesystem. Walkthrough below. |
| **Render** | `render.yaml` | *New → Blueprint*, point it at this repo. A disk needs a paid instance. |
| **Fly.io** | `fly.toml` | `fly launch --no-deploy --copy-config`, then `fly volumes create project_data --size 1`, then `fly deploy`. Listens on 8080. |
| **Railway / Heroku-like** | `Procfile` | Attach a volume and set `DATA_DIR` to it. |
| **Any server or VPS** | `Dockerfile`, `docker-compose.yml` | `SECRET_KEY=… docker compose up -d --build` |

Free tiers change often; check the current terms before relying on one. What does not change
is the requirement for a persistent disk.

### PythonAnywhere

The free "Beginner" plan runs a Flask app on a filesystem that persists, at
`https://<username>.pythonanywhere.com` with HTTPS included — which is the whole requirement
for this app. PythonAnywhere serves the app itself through `wsgi.py`, so `run.py` and Waitress
are not used there.

**1. In a Bash console on PythonAnywhere** — Consoles tab → **Bash**. This runs on
PythonAnywhere's own Linux server, in your browser. These are not commands for your own PC:
running them there installs nothing on the server, and `.venv/bin/pip` does not exist on
Windows anyway (it is `.venv\Scripts\pip` there).

```bash
cd ~
git clone https://github.com/ahisham92/Project_Management.git
cd Project_Management
python3.13 -m venv .venv          # match the Python version set on the Web tab
.venv/bin/pip install -r requirements.txt
mkdir -p ~/project-data
```

Use the same Python version here as the one selected for the web app, or the virtualenv is
ignored. The repository's default branch already holds the application, so a plain `git clone`
checks out the right code.

**2. Create the web app.** Click **Web** in the top menu bar, then the **Add a new web app**
button on the left. A short wizard appears:

| Screen | What to do |
|---|---|
| *Your web app's domain name* | Just click **Next**. On the free plan the only option is `<username>.pythonanywhere.com`. |
| *Select a Python Web framework* | Choose **Manual configuration** — it is the last entry in the list, below Django, web2py, Flask and Bottle. **Do not choose Flask.** |
| *Select a Python version* | Pick the same 3.x version your virtualenv was built with (`.venv/bin/python --version` in the console tells you). |

Choosing **Flask** generates a brand-new hello-world app under `~/mysite` and wires the site to
that instead of to this one. **Manual configuration** creates the site without generating any
code, and leaves the WSGI file for you to point at `wsgi.py`, which is what step 4 does.

**If you already created the web app with the Flask option**, there is no need to delete it and
start again: the only difference is what the WSGI file was pre-filled with, and step 4 replaces
that file entirely. Set the virtualenv, replace the WSGI file, reload. The unused `~/mysite`
folder can be left alone or deleted.

**3. Set the Virtualenv.** Back on the Web tab, scroll to the **Virtualenv** section, click
*Enter path to a virtualenv, if desired* and type
`/home/<username>/Project_Management/.venv`, then press Enter. Leaving this blank is the most
common reason the site keeps serving the old hello-world page.

**4. Edit the WSGI configuration file** (the link is on the same page) and replace everything
in it with this, substituting your username and a long random string:

```python
import os
import sys

path = "/home/<username>/Project_Management"
if path not in sys.path:
    sys.path.insert(0, path)

# Kept outside the repository so a git pull cannot disturb it.
os.environ["DATA_DIR"] = "/home/<username>/project-data"
os.environ["SECRET_KEY"] = "<a long random string>"
os.environ["HTTPS_ONLY"] = "true"
os.environ["ALLOW_SIGNUP"] = "true"   # set to false once your team has accounts

from wsgi import application  # noqa: E402
```

**5. Tick "Force HTTPS"**, then **Reload**.

### Updating a site that is already running

Nothing above needs doing again. In a **Bash** console:

```bash
cd ~/Project_Management
git pull
.venv/bin/pip install -r requirements.txt   # only when requirements.txt changed
```

then **Web** tab → **Reload**. That is the whole update. Your data is in
`~/project-data`, outside the repository, so a pull never touches it, and new database
columns are added on the first request after the reload.

After this particular update the site opens on the **choice of two doors** instead of going
straight to the portfolio. Project management moved from `/` to `/projects`; every link inside
the app already points at the new address, but a bookmark straight to `/` now lands on the door
rather than the portfolio, which is the intended change. The comment response sheets are at
`/crs` and are part of this application and this database — the four tables they need are
created on the first request after the reload, so there is nothing to run. The sheet that kept
its work in each browser moved to `/crs/classic`; anything left in somebody's browser is still
there and can be exported from it.

After the update that adds the **Specs Writer**, its tables are created on the first request
after the reload too. Administrators see its door straight away; for everybody else, tick
*Specs Writer* against their account on the Admin page. Then open **Specs Writer → Master
library** and read the master sections in from Word, or load a library file.

After the update that adds the checker and the standards basis, the options gain their
headings and the fuller starting list of questions on the first request, keeping every answer
and wording already there; the standards tables are created and filled then too.

### Triton, the quay element designer

Triton is the third door on the front page, and the **Triton** link in the top bar. It reads
the geotechnical team's Plaxis workbook and designs the quay's piles, combi and sheet pile
walls, slab and beams from it. It is an application of its own (FastAPI rather than Flask),
mounted in front of `/triton` by `wsgi.py` and behind the same sign-in as everything else:
nobody reaches a page or an API call of it without being signed in here.

**Installing it on a site that is already running** is the update above, with the new
requirements. In a **Bash** console:

```bash
cd ~/Project_Management
git pull
rm -rf ~/.cache/pip                                          # frees disk on the free plan
.venv/bin/pip install --no-cache-dir -r requirements.txt     # adds pandas, numpy, FastAPI…
```

then **Web** tab → **Reload**. Nothing changes in the WSGI file.

- **The code** is the `triton` folder, a copy of https://github.com/ahisham92/triton
  (`src/triton`); `triton/SOURCE.txt` names the commit. Change Triton in its own repository and
  copy it here again — a newer Triton then arrives with a `git pull` like everything else.
- **Its files** — projects, uploaded workbooks and designs — go in `triton` inside the data
  directory (`~/project-data/triton`), beside the database, so a pull never touches them. Set
  `TRITON_DATA_DIR` in the WSGI file to put them elsewhere.
- **Disk.** Triton's requirements add about 140 MB to the virtualenv (pandas and numpy are most
  of it), and each section with its workbook and design keeps about 8 MB. On the free plan's
  512 MB, `--no-cache-dir` matters: without it pip keeps a second copy of every download.
- **If it will not start** — a requirement missing, most likely — the rest of the site keeps
  serving, the Triton door is marked *not installed*, and `/triton/` says what went wrong.

### Selecao+ (Workload)

Selecao+ is the sixth door on the front page, and the name the Workload application goes by
now; its logo is in `workload_app/static/brand/`. Its address, its folder and its files keep the
old name, so "Workload" below means the same application.

Workload is the sixth door on the front page. It is the front end of the Workload & Profit Plan
workbook — timesheets in, projects and their deliverables, tasks, the team and the reports — and
it used to be a website of its own with a sign-in of its own. It is now mounted in front of
`/workload` by `wsgi.py`, the way Triton is, behind the same sign-in as everything else.

- **One sign-in.** Whoever is signed in here *is* the Workload account. Its own login page is
  never shown, and nobody needs a second password. An account is tied to the person (the
  account's id), not to the email or username they type, so correcting an address in **Admin**
  loses nobody their units.
- **Who sees it.** Tick **Selecao+ (workload)** for an account in **Admin**, as for any other program. An
  account without it does not see the door and is refused by address too.
- **A unit is its owner's alone.** Somebody who opens Workload for the first time has nothing
  in it and sees nobody else's units — not on a list, and not by address. To let a colleague
  see their own figures (and only those), open the unit, go to **Team**, and press *Give
  access* beside their name: the list is everybody on this site who has been given Workload.
  They can change nothing. *✕* beside their name takes it away again.
- **Units from before the move.** In the WSGI file, point `WORKLOAD_DATA_DIR` at the folder the
  old Workload site used (`/home/<you>/workload-data`). Then open Workload, press *Bring my
  units across*, and type the old Workload username and password once. The units are simply
  there from then on; no file is moved or copied. Forgotten the old password? In a Bash
  console: `python -m workload_app.admin --data-dir ~/workload-data password <old-username>`.
  A workbook that is only on your own computer goes in with *Upload* on the same page.
- **Units made by an older copy** are still workbooks on disk. The first time one is opened after
  an update it becomes the unit's own database; the old workbook is kept in that account's
  `backups` folder, untouched. Copy the `workload` folder before the first Reload all the same.
- **Its files** — its accounts and each account's units — go in `workload` inside the data
  directory unless `WORKLOAD_DATA_DIR` says otherwise, so a pull never touches them. They are
  **not** in the nightly Drive backup, which takes the database; *⭳* beside a unit downloads
  its workbook.
- **The code** is the `workload_app` folder, a copy of https://github.com/ahisham92/Workload;
  `workload_app/SOURCE.txt` names the commit. Change Workload in its own repository and copy
  it here again. It needs nothing that is not already in `requirements.txt`.
- **If it will not start**, the rest of the site keeps serving, the door is marked *not
  installed*, and `/workload/` says what went wrong.

Once this is live the old Workload web app on the host can be deleted — after its units have
been brought across, and without deleting its data folder.

### Iris (AI tools on your phone)

Iris is the seventh door on the front page. A tool that works on its own for hours (the Sketch
ProMax autopilot is the first) sends its progress and its questions here, and the person it works
for answers from their phone: one tap on an answer button, or a typed reply, and Stop or Resume
for the run. It is mounted in front of `/iris` by `wsgi.py`, the way Workload is, behind the same
sign-in as everything else.

- **Installing it** on a site that is already running is the usual update: in a **Bash** console
  `cd ~/Project_Management && git pull && .venv/bin/pip install --no-cache-dir -r requirements.txt`
  (it adds `pywebpush`), then **Web** tab → **Reload**. Nothing changes in the WSGI file.
- **Who sees it.** Tick **Iris** for an account in **Admin**. Each account connects its own tools
  and sees nobody else's.
- **On the phone.** Open `/iris/` on the phone, sign in, and choose *Add to Home Screen* (on
  iPhone, from the Share button: notifications only work from the home-screen app). Then tap
  *Turn on notifications*.
- **Connecting a tool.** In the tool's settings, *Connect your phone* shows a QR code. Scan it with
  the phone's camera and confirm. The tool appears as a tab in Iris.
- **Nothing readable is kept here.** The tool makes a key and passes it to the phone inside the QR
  code, after the `#`, so it never reaches this site. Every message is encrypted on the PC and
  decrypted on the phone; the database holds scrambled text. A notification says only which tool
  is asking. Messages are deleted after 30 days (`IRIS_KEEP_DAYS`).
- **Phone notifications** need outbound internet from the server, which PythonAnywhere's paid
  plans have. Without it Iris still works; the phone just does not buzz.
- **Its files** — the database and the key notifications are signed with — go in `iris` inside
  the data directory unless `IRIS_DATA_DIR` says otherwise, so a pull never touches them.
- **Connecting another tool** of your own: see `iris_app/README.md` and `iris_app/API.md`. A
  tool needs only HTTPS calls out; Python and C# versions are in `iris_app/clients`.
- **If it will not start**, the rest of the site keeps serving, the door is marked *not
  installed*, and `/iris/` says what went wrong.

### The older, browser-kept sheet

The comment response sheets live in this application and this database now, at `/crs`. Nothing
below needs doing to use them — a `git pull` and a **Reload** is the whole of it.

What the rest of this section is about is the sheet that came before: one HTML file that kept
its work in each person's browser. It is still mounted, out of the way at `/crs/classic`, so
that anything left in somebody's browser can be opened and exported rather than lost. It is
`crs/` in this repository and it is optional — delete the folder and the site is unaffected.

It is mounted as an application of its own. To mount a different one, put a package called
`crs` beside `app`, with a `create_app()` that returns a Flask application:

```
~/Project_Management/
  app/            ← everything, including the comment response sheets at /crs
  crs/
    __init__.py   ← def create_app(): ... returns a Flask app, served at /crs/classic
  wsgi.py
```

That is the whole contract — `wsgi.py` looks for it on the way up and mounts whatever it
finds. Nothing else changes: no new web app, no second domain, no edit to the WSGI file.

Two environment variables adjust it. Add either to the WSGI file, above the
`from wsgi import application` line:

| Variable | What it does |
|---|---|
| `CRS_APP` | Mount a factory that is not `crs:create_app` — for example `mypackage.factory:build`. |
| `CRS_URL` | Point the link at something deployed on its own instead: `https://crs.example.com/`. |

**A broken one never takes the site down.** If the package is there but will not import,
everything else keeps serving. One application failing to start is not a reason for the other
to stop answering.

**6. Open `https://<username>.pythonanywhere.com/register`** and create your account — the
first one is the administrator. There is no need to run `seed` unless you also want the demo
project; if you do, run `.venv/bin/python run.py seed` in the console first, with
`DATA_DIR=/home/<username>/project-data` set.

Two things to know about the free plan: the web app must be **renewed every month** — log in
and press *Run until 1 month from today* on the Web tab, or the site is disabled (they email a
week before) — and you get 512 MB of disk, which is far more than this app and its database
need.

**Updating it** is a console command and a button — there is no automatic deploy on the free
plan, so `.github/workflows/deploy.yml` does nothing here:

```bash
cd ~/Project_Management && git pull && .venv/bin/pip install -r requirements.txt
```

then **Reload** on the Web tab. The database is untouched by this: it lives in
`~/project-data`, outside the repository.

#### Deploying on Fly.io, field by field

If you are using Fly's **Deploy from GitHub** page, the two path boxes are asking about paths
*inside the repository*, not on your own computer — never paste a path like
`C:\Users\you\Project_Management`.

| Field | What to put | Why |
|---|---|---|
| **Managed Postgres** | leave **unchecked** | The database is a SQLite file on the volume. Postgres would sit there unused and cost money. |
| **Working directory** | leave **blank** (`./`) | `Dockerfile` and `requirements.txt` are at the repository root. |
| **Config path** | leave **blank** (`./`) | `fly.toml` is at the repository root too. |

Two things the deploy page does not do for you, both needed before the app is usable.

`flyctl` finds the app name by reading `fly.toml` in the current directory. If you deployed
from Fly's web page you probably have no local clone, so **name the app with `-a` and the
commands work from anywhere**.

Do not assume the name and region you asked for. Fly appends a suffix when the name is taken
and may place the app in a different region — both end up written into `fly.toml`, which Fly
commits back to the repository:

```bash
flyctl apps list                       # the real app name
grep -E "^app|^primary_region" fly.toml
```

Then, substituting your own app name and its region:

```bash
# 1. The volume that holds the database. It must be in the SAME region as the app,
#    or the machine cannot mount it.
flyctl volumes create project_data --size 1 --region <region> -a <app-name>

# 2. The key that signs sign-ins. Without it everyone is signed out on restart.
flyctl secrets set SECRET_KEY=<a long random string> -a <app-name>
```

On Windows PowerShell, generating that key without needing Python on your PATH:

```powershell
$key = -join ((1..64) | ForEach-Object { '{0:x}' -f (Get-Random -Maximum 16) })
flyctl secrets set SECRET_KEY=$key -a <app-name>
```

On macOS or Linux: `flyctl secrets set SECRET_KEY=$(openssl rand -hex 32) -a <app-name>`.

If the first deploy fails saying the volume `project_data` was not found, that is why — create
it and deploy again. If it complains the app name is taken, change the `app = ` line at the
top of `fly.toml`, since Fly app names are unique across all of Fly.

**Fly rewrites `fly.toml` and commits it back**, usually through a `flyio-new-files` branch and
a pull request. It has been seen to set `internal_port` to 8080 while leaving `PORT` at 8000 —
traffic is then routed to a port nothing is listening on, and the app is unreachable with
nothing in the logs to explain it. Everything here is therefore set to **8080**, the port Fly
assumes, so a regenerated file agrees with itself. The
`test_every_config_agrees_on_the_port_the_app_listens_on` test checks all three files on every
push, so a bad rewrite fails CI rather than reaching your team.

Your address is `https://<app-name>.fly.dev`. Open `/register` there to create the first
account — see *The first account, without a shell* below. Put the address in the `APP_URL`
line of `docs/index.html` and the GitHub Pages front door links straight into it.

If `flyctl ssh console` fails with `can't build tunnel for personal: websocket: failed to
WebSocket dial`, that is Fly's private-network tunnel, not the app. `flyctl wireguard reset`
usually clears it, and a corporate network or VPN blocking the gateway is the usual cause.
Nothing above needs SSH, so it is not worth fighting unless you want a shell for its own sake.

#### When the site cannot be reached

`flyctl status`, `flyctl logs` and `flyctl volumes list` go through Fly's API rather than the
SSH tunnel, so they work even when `ssh console` does not. Three things account for most of it:

**`Trial machine stopping. To run for longer than 5m0s, add a credit card`** in the logs, and
the machine shows `stopped`. Fly's trial stops a machine after five minutes whatever
`auto_stop_machines` says. A shared team app has to stay up, so this needs a card on the
account — no amount of configuration will get around it.

**`Health check 'servicecheck-00-http-8080' ... has failed`** together with a startup line
reading `running at http://localhost:8000`. The running image predates the port alignment:
Fly probes 8080 while the app listens on 8000, so the proxy never routes traffic and the site
looks dead. Redeploy so the current config is used, and check the logs then say
`running at http://localhost:8080`.

**More than one volume with the same name.** `flyctl volumes list` shows the region of each
and which machine it is attached to. Only the attached one holds your data; the others are
empty and still cost money. Destroy them with
`flyctl volumes destroy <id> -a <app-name>`, and make sure `primary_region` matches the region
of the volume that is attached — otherwise a later deploy can start a second machine on an
empty volume, and you end up with two databases that quietly disagree.

### The first account, without a shell

You do not need to run anything on the server. **The first account to register becomes the
administrator**, and registration is open while the database has no users at all — even with
`ALLOW_SIGNUP=false`. So:

1. Open `https://<your-app>/register`.
2. Create your own account. It is created as the administrator.
3. Set `ALLOW_SIGNUP=false` on the host so nobody else can register.
4. Add colleagues from **Setup → Team** (they register first, you give them a role).

`python run.py seed` is the alternative, and is only worth a shell if you want the demo
Sibline Port project on the live instance as well as an account. Use it on Render's Shell, or
`flyctl ssh console -C "python run.py seed" -a <app-name>`.

### Moving a project onto the live app

If you have been using it locally, do not rebuild the scope by hand:

1. On your own machine: **Setup → Export to Excel**.
2. On the live app: **New project** with the same code and NTP date, leaving the trades blank.
3. **Setup → Unlock**, then **Import from Excel** with that workbook.

Deliverables, weights, dates, trade splits, sections and the workflow all come across. Progress
does not — status and revision are exported for reference only — so report the current status
on the live instance once, and it is then the single copy everyone works from.

Without Docker on your own server: `pip install -r requirements.txt` then `python run.py`.
Waitress, the bundled server, is production-grade — there is no second web server to run.

### Keeping the live app up to date

`.github/workflows/tests.yml` runs the whole test suite on every push and then checks that the
app actually starts and answers `/healthz`.

`.github/workflows/deploy.yml` redeploys the running app on every push to the branch, so what
your team uses always matches the code. It does nothing until you add the secret for your
host, so it is harmless to leave in place:

- **Render** — *Settings → Deploy Hook*, then add it as the repository secret
  `RENDER_DEPLOY_HOOK`. (Render's own `autoDeploy` in `render.yaml` already does this; the
  hook is there for the case where you turn that off.)
- **Fly.io** — `fly tokens create deploy`, then add it as the secret `FLY_API_TOKEN`.

Data changes need no deployment at all: everyone is reading and writing the same database, so
a progress update is visible to the next person who loads the page.

### A backup of everything, every night, on Google Drive

The Setup sheet's Excel export is one project's *setup*. It is not a backup: it holds no
progress history, no booked hours, no minutes, no dependencies, no teams or holidays, and no
other project. **Backups** (the link beside Portfolio, for administrators) is the whole
database — every project, everything in it — in one file.

**What it does.** Takes a consistent snapshot with SQLite's own online backup, so the app
carries on serving while it runs and the copy always opens; zips it with a `manifest.json`
saying when it was taken, which projects are in it and how many rows of each thing; and puts
it on Google Drive. **The same file every night** — it finds the file by name and replaces its
contents, so there is one file, its link never changes, and Drive keeps the older contents
under *Manage versions* rather than a folder filling up with a copy a day.

**Connecting Drive from the browser**, once. On the Backups page, press *Connect Google Drive*:

1. At `console.cloud.google.com`: a project, the **Google Drive API** turned on, and an
   **OAuth client ID** of type **Web application** with one authorised redirect URI — the
   Backups page prints the exact one to paste, e.g.
   `https://you.pythonanywhere.com/backups/connected`.
2. Paste the client ID and secret into the form and press Connect. Google asks you to sign in;
   the backups go to that account's Drive, and the page then shows which account is linked.

The round trip carries a one-time `state` that this app made and checks on the way back, so a
code arriving from anywhere else is refused rather than exchanged — otherwise anyone who could
reach the page could plant their own token and tonight's database would go to a stranger's
Drive.

`python run.py drive-auth` still works for a machine with a shell instead, and now saves the
result where the app looks rather than only printing it.

**Where the key lives.** In a small `drive.json` beside the database — never in the database,
because the nightly backup uploads the database, and a key to the safe kept inside the safe is
not a plan. It is in the ignored `data/` directory, so it cannot be committed either. Anything
set in the environment (`GOOGLE_CLIENT_ID` and friends) still wins, so a host configured that
way is never overridden by something clicked in a browser. The scope asked for is `drive.file`,
the narrowest one that works: the app can see the file it created and nothing else in your
Drive.

**Every night at midnight, in your own time zone.** Pick the hour and the zone on the Backups
page — `00:00` `Africa/Cairo` — and leave *Take it automatically* ticked. The hour is kept in
that zone and converted each time it is asked for, because Egypt puts its clocks forward in
April and back in October: midnight in Cairo is 21:00 UTC in summer and 22:00 in winter, and a
fixed UTC hour is right for half the year.

Ticked, **nothing else has to be scheduled**. The app checks on ordinary page loads and takes
the backup itself, off the request, once the hour has passed and nothing has run — so a night
the server was idle is caught the next time anybody opens a page rather than skipped. Only a
run that actually reached Drive settles it; a failed one does not count as a backup.

A scheduler is still the belt to that pair of braces, and on PythonAnywhere it goes on the
**Tasks** tab (a free account gets one task a day, and they run in **UTC** — the Backups page
prints today's UTC equivalent of your hour):

```bash
cd ~/Project_Management && python run.py backup --if-due
```

`--if-due` does nothing when tonight's has already been taken, so the same command can be run
by a scheduler and by hand without producing two.

The Backups page lists what has run, whether each one worked, and links the file on Drive; a
backup failing quietly for three weeks is worse than none, so that page is where to notice.

**Putting one back.** Download the file from Drive and:

```bash
python run.py restore project-control-backup.zip
```

It prints what is in the backup, asks before writing anything, and keeps the database it
replaced beside the new one. Restoring is deliberately not a button on the page: it discards
everything since the backup was taken.

One thing worth knowing: the backup holds the `users` table, which means password hashes. They
are hashes, not passwords, and the file is private to your own Drive — but it is a file worth
keeping in a Drive you control rather than a shared one.

### Several people at once

SQLite allows one writer at a time. The app uses write-ahead logging so reads never block, and
waits up to ten seconds (`SQLITE_BUSY_TIMEOUT_MS`) for a write rather than failing — without
that wait, two people saving at the same moment get "database is locked". A test in
`tests/test_hosting.py` drives six clients writing at once to hold this honest.

That is comfortable for a team working on projects together. It is not built for hundreds of
simultaneous writers; if you ever get there, the database layer is small and isolated in
`app/db.py`.

### On your own machine, for people on the same network

`python run.py` listens on every interface, so colleagues can open
`http://<your-computer's-IP>:8000` while your machine is on and they are on the same network.
The traffic is not encrypted — fine for a trusted office network, not for anything sensitive,
and not a substitute for hosting it.

### Settings

All optional — see `.env.example`.

| Variable | Purpose |
|---|---|
| `SECRET_KEY` | Signs the session cookie. Generated and stored in `data/` if unset. |
| `PORT` | Listen port (default `8000`). |
| `DATA_DIR` | Directory holding `pm.sqlite` (default `data/`). Point at a volume when deploying. |
| `DATABASE_FILE` | Full path to the database file, if you'd rather set it directly. |
| `HTTPS_ONLY` | `true` marks the session cookie `Secure`. Set once you are serving over HTTPS. |
| `ALLOW_SIGNUP` | `false` blocks self-registration. The first account is always allowed. |
| `SQLITE_BUSY_TIMEOUT_MS` | How long a write waits for another to finish (default `10000`). |
| `SEED_EMAIL` / `SEED_PASSWORD` / `SEED_NAME` | Used by `python run.py seed`. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_REFRESH_TOKEN` | The nightly backup's Google Drive account. Only needed if you would rather not connect it from the Backups page; set here, they win over anything set there. |
| `GOOGLE_DRIVE_FOLDER_ID` | Which Drive folder the backup goes in. Its own My Drive if unset. |
| `BACKUP_FILE_NAME` | The one file that gets replaced (default `project-control-backup.zip`). |
| `ANTHROPIC_API_KEY` / `ANTHROPIC_MODEL` | Carmen's Anthropic account. Only needed if you would rather not connect her from her own tab; set here, they win over anything set there. |
| `ANTHROPIC_BASE_URL` | Where Carmen sends her requests. For a gateway, or for the stand-in the browser test runs. |

The **setup password** is not an environment variable — it is stored per project and changed
on the Setup sheet itself.

---

## Access model

- Accounts are email + password; passwords are stored as salted scrypt hashes.
- Sessions are signed, httpOnly cookies, so tokens are not reachable from page scripts.
- The **first** account created becomes an administrator and can see every project.
- Everyone else sees only projects they own or have been added to. A project someone
  cannot see is reported as missing, so the app never confirms that an id exists.
- Per-project roles: **owner** (everything, including deleting the project), **manager**
  (edit setup and team), **member** (report progress, book hours), **viewer** (read only).

---

## Tests

```bash
pip install -r requirements-dev.txt
python -m pytest
```

536 tests: the calculation engine (the workflow step dates, the stepped planned figure,
resubmissions and the revision cap, and the workbook's own weights, earned progress and
per-trade man-months), the programme (durations both ways round, the four link kinds with
negative lags, the forward and backward passes, float and the critical path, cascading
shifts, refused loops, why a line cannot start where it is drawn, the routes through
the network, untangling the diagram, and the schedule and dependency workbooks), working
calendars (the two working weeks, holidays for one team or all of them, durations and lags in
working days, dates moved off a day off, planned progress that does not tick over a weekend,
and the flag on a submission with a holiday in its run-up), the minutes register
(filters, search, sorting, renumbering on a move, and the Word output), the internal weekly
register (kept apart from the client's, and either one read as at a past date), the nightly backup
(what a backup holds, that it restores, that a bad one is refused, and — against a stand-in
Google — that the same file is replaced rather than a second one made), the web layer
(sign-in, every page, reporting progress by status, raising revisions, booking hours, the
dd/mm/yyyy dates, the setup lock and the permission rules), sorting, Save all, the print
output, the Excel round trips, editing in the row, the live check, and what hosting needs —
the health check, six people writing at the same time, and the deployment files agreeing
with each other.

There is also a browser smoke test that drives the real app:

```bash
python -m playwright install chromium
python run.py seed && python run.py      # in one terminal
python e2e/smoke.py                      # in another
```

Run it against a freshly seeded database — it books hours, so repeated runs against the
same database accumulate them.

Its 45 steps cover both themes and the mobile layout, and each screenshot lands in
`e2e/screenshots/`. Among them: recording progress in the row, linking two deliverables and
watching what follows shift, moving either end of a link, dragging a box in the network,
taking the schedule out to Excel and importing the edited workbook back, reading a bar by
hovering it and folding the tables away under the charts, untangling the diagram with Simplify, tracing the critical path and keeping it
when an unsequenced line finishes after it, drawing a
link by dragging between two boxes and erasing it by clicking the line, opening a deliverable
in its panel, setting up two teams with a holiday between them, printing a chart on a sheet of
its own, keeping an internal weekly list apart from the client's minutes and reading it as at a
past date, and a second window picking up a change on its own.

---

## Layout

```
run.py                  start the server, seed, create accounts
requirements.txt        the two packages the app needs
app/
  calc.py               progress, schedule and earned-value maths (no I/O — directly testable)
  schema.sql            database schema
  db.py                 SQLite access
  auth.py               passwords, sessions, per-project permissions
  service.py            loading and roll-up helpers
  charts.py             charts drawn as inline SVG on the server
  filters.py            template formatting helpers
  workflow.py           the design workflow: steps, their dates, and revision rules
  excel.py              writing and reading the setup workbook
  dates.py              dd/mm/yyyy in, ISO stored
  sorting.py            column ordering for the progress and schedule tables
  schedule.py           durations, dependencies, float and the critical path
  calendars.py          working weeks and holidays: which days a team is in
  layout.py             untangling the dependency diagram: layers and crossings
  minutes.py            minutes of meeting: filtering, sorting, open/closed and time/cost
  minutes_doc.py        the Word documents built from the minutes
  word.py               writes a .docx with the standard library — no extra package
  seed.py               loads the demo project
  views/                the pages
  templates/            Jinja2 templates
  static/               one stylesheet, one small script
seed/                   the Sibline Port project as JSON
tests/                  pytest suite
e2e/smoke.py            browser smoke test
```

Charts are generated as SVG by `app/charts.py` rather than by a JavaScript library, so the
pages need no bundler, no CDN and no internet connection, and they print correctly. The
only JavaScript is a small script for the theme toggle, chart tooltips and delete
confirmations — every page works with it switched off.
