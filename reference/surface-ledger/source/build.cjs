const fs=require('node:fs');
const path=require('node:path');
const root=__dirname;
const esbuild=require(process.env.ESBUILD_PATH||'esbuild');
const three=process.env.THREE_PATH||path.resolve(path.dirname(require.resolve('three')),'..');
const entry=fs.readFileSync(path.join(root,'app.js'),'utf8')+'\n'+fs.readFileSync(path.join(root,'quote.part'),'utf8').replace('__BELLARA_PUBLIC_ORIGIN__',process.env.BELLARA_PUBLIC_URL||'https://bellara-study-4ba.vercel.app/');
const result=esbuild.buildSync({stdin:{contents:entry,resolveDir:root,sourcefile:'viewer.js'},bundle:true,minify:true,legalComments:'inline',format:'iife',target:'es2020',write:false,alias:{'three/addons/controls/OrbitControls.js':path.join(three,'examples/jsm/controls/OrbitControls.js'),'three':path.join(three,'build/three.module.js')}});
const code=result.outputFiles[0].text.replace(/<\/script/gi,'<\\/script');
const template=fs.readFileSync(path.join(root,'page.html'),'utf8');
const license=fs.readFileSync(path.join(three,'LICENSE'),'utf8');
const output=template.replace('</head>',()=> '<!-- Three.js\n'+license+'\n-->\n</head>').replace('/*STYLE*/',()=>fs.readFileSync(path.join(root,'style.css'),'utf8')).replace('/*SCRIPT*/',()=>code);
const target=process.env.BELLARA_OUTPUT||path.join(root,'..',...(path.basename(root)==='work'?['outputs']:[]),'index.html');
fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,output);


