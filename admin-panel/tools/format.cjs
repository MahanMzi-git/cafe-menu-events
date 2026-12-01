const fs=require('fs'),path=require('path'),parser=require('@babel/parser'),generate=require('@babel/generator').default,postcss=require('postcss');
function walk(dir){for(const entry of fs.readdirSync(dir,{withFileTypes:true})){const file=path.join(dir,entry.name);if(entry.isDirectory())walk(file);else if(/\.(jsx|js)$/.test(file)){const src=fs.readFileSync(file,'utf8');const ast=parser.parse(src,{sourceType:'module',plugins:['jsx']});fs.writeFileSync(file,generate(ast,{comments:true,jsescOption:{minimal:true}},src).code+'\n');}}}
walk('admin-panel/src');
const file='admin-panel/src/styles/app.css',ast=postcss.parse(fs.readFileSync(file,'utf8'));
// Remove earlier declarations made redundant by the final mobile refinements.
const media=[...ast.nodes].filter(n=>n.type==='atrule'&&n.name==='media');
for(const m of media.filter(m=>m.params==='(max-width:699px)')){for(const rule of [...m.nodes||[]]){if(rule.type!=='rule')continue;for(const earlier of media){if(earlier===m)break;if(!['(max-width:699px)','(max-width:359px)'].includes(earlier.params))continue;for(const er of [...earlier.nodes||[]]){if(er.type!=='rule'||er.selector!==rule.selector)continue;for(const decl of [...er.nodes])if(decl.type==='decl'&&rule.nodes.some(d=>d.type==='decl'&&d.prop===decl.prop))decl.remove();if(!er.nodes.length)er.remove();}}}}
function print(n,depth=0){const indent='  '.repeat(depth);if(n.type==='decl')return `${indent}${n.prop}: ${n.value}${n.important?' !important':''};`;if(n.type==='comment')return `${indent}/* ${n.text} */`;const title=n.type==='atrule'?'@'+n.name+(n.params?' '+n.params:''):n.selector;if(!n.nodes)return `${indent}${title};`;return `${indent}${title} {\n${n.nodes.map(c=>print(c,depth+1)).join('\n')}\n${indent}}`;}
fs.writeFileSync(file,ast.nodes.map(n=>print(n)).join('\n\n')+'\n');
console.log('Formatted independent source files.');
