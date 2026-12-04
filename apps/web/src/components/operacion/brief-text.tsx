// El brief completo, escrito con «## » para las secciones y «- » para las listas. Lo usan el brief en PDF y la pantalla del equipo.

/** El brief se escribe con «## » para las secciones y «- » para las listas. Aquí se vuelve papel. */
export function BriefText({ text, className = "hoja-brief" }: { text: string; className?: string }) {
  const blocks: React.ReactNode[] = [];
  let list: string[] = [];
  const flush = () => {
    if (!list.length) return;
    blocks.push(
      <ul key={`l${blocks.length}`}>
        {list.map((li, i) => (
          <li key={i}>{li}</li>
        ))}
      </ul>,
    );
    list = [];
  };
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line) {
      flush();
      continue;
    }
    if (/^#{1,3}\s/.test(line)) {
      flush();
      blocks.push(<h3 key={`h${blocks.length}`}>{line.replace(/^#{1,3}\s+/, "")}</h3>);
    } else if (/^[-•*]\s/.test(line)) {
      list.push(line.replace(/^[-•*]\s+/, ""));
    } else {
      flush();
      blocks.push(<p key={`p${blocks.length}`}>{line}</p>);
    }
  }
  flush();
  return <div className={className}>{blocks}</div>;
}

