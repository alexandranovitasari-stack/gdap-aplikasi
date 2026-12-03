import fs from 'node:fs/promises';
export async function checkedEnvironment(){
 const config=JSON.parse(await fs.readFile(new URL('../development.json',import.meta.url),'utf8'));
 if(config.environment!=='staging'||!/^[a-z]{20}$/.test(config.projectRef)||config.projectRef===config.productionProjectRef||config.projectRef==='jyhiiraqabfmsvvoqyqf')throw Error('Development must not target the primary database.');
 return config;
}
