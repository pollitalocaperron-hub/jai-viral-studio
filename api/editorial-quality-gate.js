const STOP = new Set(["para","como","sobre","desde","hasta","donde","cuando","porque","este","esta","estos","estas","tema","video","vídeo","explica","explicar","hoy","cada","entre","despues","antes","tambien","puede","debe","ser","una","uno","por","con","sin","del","las","los","que","the","and","for","with","from","into","this","that"]);
const normalize = value => String(value || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const words = value => normalize(value).split(/\s+/).filter(word => word.length >= 4 && !STOP.has(word));
const overlap = (a,b) => { const left=new Set(words(a)), right=new Set(words(b)); if(!left.size||!right.size)return 0; let common=0; for(const word of left)if(right.has(word))common++; return common/Math.min(left.size,right.size); };
export function assessEditorialProduction({topic,plan}={}) {
 const issues=[]; const script=String(plan?.script||"").trim(); const scenes=Array.isArray(plan?.story)?plan.story:[];
 if(plan?.fallback_mode===true || /editor local determinista|sin ia/i.test(String(plan?.provider||""))) issues.push("El plan procede del editor local de contingencia; no contiene una investigación ni una narración temática generada.");
 const scriptWords=words(script).length;
 if(scriptWords<55)issues.push("La narración es demasiado corta para sostener una pieza explicativa completa ("+scriptWords+" palabras significativas).");
 const topicWords=words(topic);
 const scriptTokens=new Set(words(script));
 const topicMatches=topicWords.filter(word=>scriptTokens.has(word));
 if(topicWords.length && topicMatches.length===0)issues.push("La narración no menciona ni desarrolla términos concretos del tema solicitado.");
 const generic=/clean editorial concept board|four separated visual stages|current concept card|neutral graphic space|bloque visual \d+|marco editorial/i;
 if(scenes.some(scene=>generic.test([scene?.visual_subject,scene?.visual_state,scene?.visual_action,scene?.visual_prompt_en].join(" "))))issues.push("El storyboard contiene una plantilla gráfica genérica en lugar de representar el fenómeno o la historia del tema.");
 if(scenes.length<4 || scenes.length>5)issues.push("El storyboard no contiene entre cuatro y cinco escenas conceptuales.");
 const descriptors=scenes.map(scene=>[scene?.teaching_point,scene?.visual_action].join(" "));
 for(let i=0;i<descriptors.length;i++)for(let j=i+1;j<descriptors.length;j++){
  if(overlap(descriptors[i],descriptors[j])>=0.88)issues.push("Las escenas "+(i+1)+" y "+(j+1)+" repiten prácticamente la misma enseñanza o acción.");
 }
 if(scenes.length>=4 && new Set(descriptors.map(normalize)).size<4)issues.push("Las escenas no aportan cuatro avances narrativos distintos.");
 const brief=Array.isArray(plan?.research_brief)?plan.research_brief.filter(item=>String(item||"").trim()):[];
 const audit=Array.isArray(plan?.fact_audit)?plan.fact_audit:[];
 const sources=Array.isArray(plan?.research_sources)?plan.research_sources:[];
 const citedIds=audit.flatMap(item=>Array.isArray(item?.source_ids)?item.source_ids:[]);
 if(brief.length<4)issues.push("La investigación temática no contiene al menos cuatro hallazgos o puntos de contexto diferenciados.");
 if(!audit.length)issues.push("No existe una auditoría de afirmaciones que distinga hechos, conocimiento general e incertidumbre.");
 if(!sources.length&&!citedIds.length)issues.push("No se recuperó ni seleccionó ninguna fuente verificable para respaldar la investigación.");
 return Object.freeze({ready:issues.length===0,issues,script_word_count:scriptWords,topic_terms_matched:topicMatches,research_brief_count:brief.length,fact_audit_count:audit.length,source_count:sources.length,cited_source_count:new Set(citedIds).size});
}
