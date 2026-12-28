import React from 'react'

// Makers write listings with blank lines between paragraphs and "- " lists.
export function descriptionBlocks(text) {
  const blocks = []
  for (const part of String(text || '').trim().split(/\n\s*\n/)) {
    let prose = []
    let list = null
    const flush = () => { if (prose.length) blocks.push({ text: prose.join(' ') }); prose = [] }
    for (const line of part.split('\n').map(value => value.trim()).filter(Boolean)) {
      const bullet = /^[-*•]\s+(.+)$/.exec(line)
      if (!bullet) { list = null; prose.push(line); continue }
      flush()
      if (!list) { list = []; blocks.push({ list }) }
      list.push(bullet[1])
    }
    flush()
  }
  return blocks
}

// A listing's description with its maker's own paragraphs and lists.
export function DescriptionText({ text, id }) {
  const blocks = descriptionBlocks(text)
  return (
    <div id={id} className="st-detail-desc">
      {blocks.map((block, index) => block.list
        ? <ul key={index}>{block.list.map((entry, n) => <li key={n}>{entry}</li>)}</ul>
        : <p key={index} className={blocks[index + 1]?.list && block.text.length <= 60 ? 'is-label' : undefined}>{block.text}</p>)}
    </div>
  )
}
