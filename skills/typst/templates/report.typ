// Copy beside your document, import `report`, and customize freely.
#let report(
  title: none,
  subtitle: none,
  author: none,
  paper: "a4",
  margin: (x: 20mm, y: 20mm),
  body-font: "Libertinus Serif",
  heading-font: "Libertinus Serif",
  font-size: 10.5pt,
  lang: "en",
  accent: rgb("184e77"),
  body,
) = {
  let ink = rgb("14191f")
  let muted = rgb("4e5865")
  let rule = rgb("d4d8df")

  set document(title: title, author: if author == none { () } else { author })
  set page(
    paper: paper,
    margin: margin,
    footer: context {
      set text(size: 8.5pt, fill: muted)
      line(length: 100%, stroke: 0.4pt + rule)
      v(4pt)
      grid(
        columns: (1fr, auto),
        if title != none { title } else { [] },
        counter(page).display("1"),
      )
    },
  )
  set text(font: body-font, size: font-size, fill: ink, lang: lang)
  set par(leading: 0.7em, spacing: 1em)
  show heading: set text(font: heading-font, fill: ink)
  show heading.where(level: 1): it => {
    set text(size: 15pt, weight: "bold", fill: accent)
    block(above: 1.5em, below: 0.65em, sticky: true, it)
  }
  show heading.where(level: 2): it => {
    set text(size: 12pt, weight: "bold", fill: ink)
    block(above: 1.25em, below: 0.5em, sticky: true, it)
  }
  set table(
    inset: (x: 6pt, y: 5.5pt),
    stroke: (x, y) => (
      top: if y == 0 { 1.1pt + ink } else if y == 1 { 0.75pt + ink } else { 0.35pt + rule },
      bottom: 0.35pt + rule,
      left: none,
      right: none,
    ),
  )

  if title != none {
    text(font: heading-font, size: 24pt, weight: "bold", fill: ink, title)
    v(5pt)
  }
  if subtitle != none {
    text(size: 12pt, fill: muted, subtitle)
    v(6pt)
  }
  if author != none {
    text(size: 9.5pt, fill: muted, author)
    v(6pt)
  }
  if title != none or subtitle != none or author != none {
    line(length: 100%, stroke: 0.75pt + accent)
    v(10pt)
  }
  body
}
