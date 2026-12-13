import { createClient } from '@supabase/supabase-js';
import { readFileSync, existsSync } from 'node:fs';

const loadEnv=(p)=>{if(!existsSync(p))return{};const o={};for(const line of readFileSync(p,'utf8').split(/\r?\n/)){const m=line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);if(m&&!m[1].startsWith('#'))o[m[1]]=m[2].replace(/^"|"$/g,'');}return o;};
const env={...loadEnv('backend/.env.keys'),...process.env};
const url=env.SUPABASE_URL||'https://qdnlclphbnsddnixqnkv.supabase.co';
const key=env.SUPABASE_SERVICE_ROLE_KEY;
if(!key){console.log('NO_SERVICE_KEY');process.exit(0);}
const admin=createClient(url,key,{auth:{persistSession:false}});
const {data,error}=await admin.from('profiles').select('id,full_name,email,phone,phone_verified_at,role,status,auth_user_id').order('role');
if(error){console.log('profiles error',error.message);process.exit(1);}
for(const p of data||[]) console.log(p.role, p.status, 'phone='+(p.phone?'yes':'no'), 'verified='+(p.phone_verified_at?'yes':'no'), p.email||'', p.full_name||'');
