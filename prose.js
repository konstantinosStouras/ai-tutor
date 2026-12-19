import { lexer } from "./marked.js?v=13.0.3";

export const escapeText = value => String(value ?? "").replace(/[&<>"']/g, c =>
  ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"})[c]);

// Use the lexer only. Model output never supplies HTML, attributes, URLs or media.
function blocks(tokens, depth=0) {
  if (depth > 32) throw Error("Excessive nesting");
  const render = items => blocks(items, depth+1);
  return tokens.map(t => {
    const inner = () => t.tokens ? render(t.tokens) : escapeText(t.text);
    switch (t.type) {
      case "paragraph": return "<p>"+inner()+"</p>";
      case "strong": return "<strong>"+inner()+"</strong>";
      case "em": return "<em>"+inner()+"</em>";
      case "del": return "<del>"+inner()+"</del>";
      case "br": return "<br>";
      case "space": return "";
      case "hr": return "<hr>";
      case "heading": return "<h3>"+inner()+"</h3>";
      case "blockquote": return "<blockquote>"+inner()+"</blockquote>";
      case "code": return "<pre><code>"+escapeText(t.text)+"</code></pre>";
      case "codespan": return "<code>"+escapeText(t.text.replace(/&(?:lt|gt|amp|quot|#39);/g,
        key=>({"&lt;":"<","&gt;":">","&amp;":"&","&quot;":'"',"&#39;":"'"}[key])))+"</code>";
      case "list": {
        const open = t.ordered ? '<ol start="'+(Number(t.start)||0)+'">' : "<ul>";
        return open + t.items.map(i=>"<li>"+render(i.tokens)+"</li>").join("") + (t.ordered?"</ol>":"</ul>");
      }
      case "table": {
        const row = (cells,tag) => "<tr>"+cells.map(c=>"<"+tag+">"+render(c.tokens)+"</"+tag+">").join("")+"</tr>";
        return "<table><thead>"+row(t.header,"th")+"</thead><tbody>"+t.rows.map(r=>row(r,"td")).join("")+"</tbody></table>";
      }
      case "link": return inner();
      case "image": return escapeText(t.text);
      case "escape": return escapeText(t.raw.slice(1));
      case "text": if (t.tokens) return inner();
      default: return escapeText(t.raw ?? t.text);
    }
  }).join("");
}

export function prose(value) {
  const text = String(value ?? "");
  let html;
  try { html = blocks(lexer(text,{gfm:true,breaks:true})); }
  catch { html = "<p>"+escapeText(text).replace(/\n/g,"<br>")+"</p>"; }
  return '<div class="tutor-prose" dir="auto">'+html+'</div>';
}
