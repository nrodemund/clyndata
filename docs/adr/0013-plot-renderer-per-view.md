# 0013 – Plot renderer is chosen by the view

**Status:** accepted

## Context
Different plotting libraries have different strengths: uPlot is tiny and very
fast for long ICU time series, while Plotly offers rich interaction and many
chart types but weighs about 4.6 MB.

## Decision
The plot element takes a `renderer` (`uplot`, `plotly`), set by generic views
(`GenericPlotView[uPlot]`, `GenericPlotView[plotly]`) that derived views
extend. Both renderers receive the same normalized series (from items plus
style), and renderers are loaded on demand.

## Consequences
- Installations pick per view. Plotly costs nothing unless used.
- A new renderer is one component that implements the series contract.
