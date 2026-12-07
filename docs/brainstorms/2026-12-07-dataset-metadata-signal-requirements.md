# Dataset facts for specs: the `denebData` signal

**Issue:** #813 — a spec cannot tell that its dataset was cut off at the row limit.

Deneb gives every spec a built-in signal, `denebData`, that describes each
dataset as the host delivered it. The first cut carries two facts for the main
dataset: `denebData.dataset.isTruncated` and `denebData.dataset.rowCount`.

## Problem

Power BI hands a visual at most 30,000 rows in one window. By default Deneb
stops there. With **Override row limit** on, Deneb asks for more, and Power BI
can still stop supplying rows before the result is complete.

In both cases the chart is drawn from part of the data and nothing tells the
spec. An author cannot show a message, or take any other action, when the
picture is incomplete.

The workaround reported in #813 counts the rows and compares the count with a
hard-coded 30,000. It has three faults:

- It breaks if the limit ever changes.
- It cannot tell a dataset of exactly 30,000 rows from one that was cut at
  30,000.
- The count is not dependable. In Vega, a transform written on `dataset`
  (a `filter`, for example) changes what `length(data('dataset'))` returns, so
  it need not match what the host delivered.

Power BI does report when the rows it has handed over are only part of the
result. Deneb uses that report to decide whether to ask for more, and does not
pass it on to the spec.

## Goals

- A spec can tell that the host has more rows than it supplied, whatever the
  reason, without knowing any limit.
- A spec can read how many rows the host supplied, whatever its own transforms
  do.
- The shape has room for more than one host-supplied dataset, and for more
  facts, without a rename.
- It behaves the same in Deneb and Deneb Runtime, and in Vega and Vega-Lite. A
  template that uses it still works on another host.

## Non-goals

- Exposing the row limit as a number.
- Facts about fields (display name, role, data type, format string).
- Any other dataset fact, such as whether a cross-highlight is active.
- Supplementary datasets. Only their place in the shape is settled here.
- A message of Deneb's own, for readers or authors. The spec decides what to
  show.
- Changing how or when Deneb asks for more rows, or what it shows while it
  waits.
- Values Power BI computes on the data view (minimum, maximum, subtotals).

## Decisions

- **Keyed by dataset name: `denebData.<name>.<fact>`.** It mirrors
  `data('dataset')`, and template metadata is already keyed the same way
  (`DATASET_DEFAULT_NAME` in
  [packages/data-core/src/lib/dataset/constants.ts](../../packages/data-core/src/lib/dataset/constants.ts)).
  A later host-supplied dataset gets an entry under its own name.
- **A signal of its own, apart from `denebContainer`.** Vega re-evaluates an
  expression when a signal it reads changes, and it tracks whole signals, not
  properties. `denebContainer` changes on every scroll and resize.
- **A signal, not an expression function.** Vega does not re-evaluate a custom
  function when its answer changes.
- **A flag, not the limit.** Once Deneb asks for more rows the limit is memory
  and not a row count, so a number would say little. With the flag there is
  nothing to hard-code.
- **Facts describe the data as delivered.** Each entry describes the rows the
  host supplied, before any transform in the spec. That is what makes
  `rowCount` worth having.
- **Only slow-changing facts.** One signal serves every dataset, so a change to
  any entry re-evaluates every expression that reads `denebData`. That is
  harmless while entries change only when data arrives. Anything that changes
  without new data, such as selection state, stays out.
- **Field facts wait.** A field name inside an expression has to be known to
  field tracking, or it breaks when a field is renamed and when a template is
  exported. That needs a design of its own.
- **The two facts are named `isTruncated` and `rowCount`.**
- **Whether a cross-highlight is active is not in the first cut.** The dataset
  already knows it, so it can follow without a change of shape.
- **The author's own `denebData` wins.** A spec that defines the name keeps its
  definition, the same rule as `denebContainer`.
- **No release is named.** The work is planned without a target version.

## Behaviour

**The signal**

- R1. Every spec gets a signal named `denebData` (a param in Vega-Lite). It can
  be read in expressions wherever `denebContainer` can.
- R2. Its value is an object with one entry for each dataset Deneb supplies,
  keyed by the dataset's name. Today there is one: `dataset`.
- R3. Each entry has `isTruncated` (true or false) and `rowCount` (a number).
- R4. If the spec defines a top-level signal named `denebData`, or a Vega-Lite
  param of that name in any view, the author's definition is kept and Deneb
  adds none.
- R5. The signal is present in Deneb, in Deneb Runtime and on any other host of
  the viewer. A host that reports nothing about its data gets
  `isTruncated: false` and a `rowCount` equal to the number of rows supplied.
- R6. The current values show in the editor's signal viewer, like any other
  signal.

**`rowCount`**

- R7. `rowCount` is the number of rows the host delivered for that dataset,
  counted before any transform in the spec.

**`isTruncated`**

- R8. `isTruncated` is true when the host has indicated that more rows exist
  than it delivered, and false otherwise.
- R9. With **Override row limit** off, it is true when Power BI reports that
  the delivered window is only part of the result.
- R10. With **Override row limit** on, it is true when Power BI declines to
  supply further rows while more exist. It is false when the last rows arrive.
- R11. A row count never sets it by itself. A dataset that fills the window
  exactly, with no rows left behind, is not truncated.

**Consistency with the rows**

- R12. The facts always describe the rows the chart is drawn from. They change
  in the same update as the rows: a spec never sees new rows with old facts, or
  old rows with new facts.
- R13. When Deneb keeps the rows it already holds and sets aside a partial
  re-delivery from the host, the facts stay as they were.

## Examples

- AE1. **Covers R7, R9.** 29,999 rows, override off: `rowCount` 29999,
  `isTruncated` false.
- AE2. **Covers R9, R11.** Exactly 30,000 rows, override off: `rowCount` 30000,
  `isTruncated` false.
- AE3. **Covers R7, R9.** 30,001 rows, override off: `rowCount` 30000,
  `isTruncated` true.
- AE4. **Covers R10.** 30,001 rows, override on, every row arrives: `rowCount`
  30001, `isTruncated` false.
- AE5. **Covers R10.** Override on, and Power BI stops supplying rows part-way
  through a larger result: `rowCount` is the number received, `isTruncated`
  true.
- AE6. **Covers R7.** A Vega spec with a `filter` on `dataset` that keeps 10 of
  500 rows: `rowCount` 500.
- AE7. **Covers R13.** Override on, 45,000 rows fully loaded. The author opens
  the editor and Power BI sends only the first window again: `rowCount` stays
  45000, `isTruncated` stays false.
- AE8. **Covers R4.** A spec that defines its own `denebData` signal reads its
  own value.
- AE9. **Covers R5.** The web sample, which supplies 9 rows and no flag:
  `rowCount` 9, `isTruncated` false.
- AE10. **Covers R7, R8.** A filter leaves no rows: `rowCount` 0, `isTruncated`
  false.

## What is already known

Checked in Power BI Desktop 2.159.883.0 on 2026-12-07, override off, one
column from tables of fixed size:

| Rows in the table | Rows delivered | Power BI reports partial data |
| ----------------- | -------------- | ----------------------------- |
| 29,999            | 29,999         | No                            |
| 30,000            | 30,000         | No                            |
| 30,001            | 30,000         | Yes                           |

Microsoft's documentation for fetching more data says a request for more rows
is refused once a limit is reached. Deneb asks for more only when Power BI has
reported partial data, so a refusal always means rows were left behind.

## Validation gates

- Desktop: repeat the three-table check against the built feature, with the
  override off and on (AE1 to AE4).
- Power BI Service: the same check. The Service has not been tested yet.
- Editor: AE7, opening the editor on a fully loaded dataset of more than one
  window.
- Deneb Runtime: AE3 in the viewer-only build.
- The reporter's case: a spec that shows a message when
  `denebData.dataset.isTruncated` is true, with no hard-coded limit.

## Known limits

- While Deneb is still asking for rows it draws no chart, so the facts cannot
  be seen until loading ends. In an export to PDF or PowerPoint with **Override
  row limit** on, the picture can be captured before then. This is existing
  behaviour and the feature does not change it.
- A spec that already has a signal or param named `denebData` gets none of
  this (R4).
- A spec that does not use the dataset Deneb supplies keeps the facts from the
  last time its view was built. The viewer does not act on a data change for
  such a spec.
- If mapping the data fails and no rows are stored, `rowCount` is 0 and
  `isTruncated` still says what Power BI reported.

## Open questions

**Deferred to planning**

- [Affects R5, R12][Technical] How the facts travel from the host to the
  viewer, and how they are written on both paths that deliver rows to a view:
  a rebuild of the view, and an update of the data in place.
- [Affects R13][Technical] Where the facts are stored so that they stay with
  the rows Deneb holds and are never read from the latest delivery.
- [Affects R1][Technical] Whether the Vega-Lite param needs anything beyond
  what `denebContainer` already does.
- [Affects R9, R10][Needs research] Whether the Power BI Service reports
  partial data as Desktop does.
- [Technical] Whether template export or import needs any change. None is
  expected, because no field name appears in the signal.
- Where the signal is documented for authors. The documentation site is a
  separate repository.

## Risks

- **Power BI changes how it reports partial data.** The flag would then be
  wrong without any error. The three-table check is cheap to repeat when the
  Power BI API version is raised.
- **Authors read `isTruncated` as "the data is wrong".** The documentation
  should say what it means: the host has more rows than it supplied.
- **Later facts make the signal change often.** That would re-run every
  expression that reads it. The rule in Decisions keeps fast-changing facts
  out.
