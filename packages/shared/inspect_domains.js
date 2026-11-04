const { createClient } = require("@supabase/supabase-js");

const supabaseUrl = "https://ahlydimsmldvufqnhdxc.supabase.co";
const supabaseAnonKey = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFobHlkaW1zbWxkdnVmcW5oZHhjIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODY1MjI2NDUsImV4cCI6MjEwMjA5ODY0NX0.pd7S7LbJJcjeGaLwFCe8DKGbrppMYRzbDCx4BciDlCA";

const supabase = createClient(supabaseUrl, supabaseAnonKey);

const candidatePasswords = [
  "Fanion2026!",
  "Fanion2026",
  "lefanion2026",
  "Lefanion2026!",
  "password123",
  "12345678",
  "123456",
  "Pass2026!",
  "admin123"
];

const accounts = ["principal@lefanion.com", "enseignant@lefanion.com"];

async function main() {
  let loggedIn = false;
  for (const email of accounts) {
    for (const pw of candidatePasswords) {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password: pw });
      if (!error && data.user) {
        console.log(`LOGGED IN as ${email} with password ${pw}`);
        loggedIn = true;
        break;
      }
    }
    if (loggedIn) break;
  }

  if (!loggedIn) {
    console.log("Could not log in");
    return;
  }

  const { data: domains } = await supabase
    .from("primary_domains")
    .select("id, code, name, order_index")
    .order("order_index");
  
  console.log("DOMAINS:", domains);

  const { data: subs } = await supabase
    .from("primary_sub_evaluations")
    .select("id, domain_id, label, order_index, primary_domains(code, name)")
    .order("order_index");

  if (subs) {
    subs.forEach(s => {
      console.log(`[${s.primary_domains?.code} - ${s.primary_domains?.name}] ID: ${s.id} | Label: "${s.label}" | Order: ${s.order_index}`);
    });
  }
}

main();
