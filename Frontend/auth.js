const API = "/api/auth"; // same server as the pages

/* ================= SIGNUP ================= */

async function signup(){

const name = document.getElementById("name").value;
const email = document.getElementById("email").value;
const password = document.getElementById("password").value;

try{

const res = await fetch(`${API}/signup`,{
method:"POST",
headers:{
"Content-Type":"application/json"
},
body:JSON.stringify({
name,
email,
password
})
});

const data = await res.json();

if(data.message){

alert(data.message);

if(data.message === "User created successfully"){
window.location.href = "login.html";
}

}else{

alert(data.error || "Signup failed");

}

}catch(err){

console.error("Signup error:", err);
alert("Server error");

}

}


/* ================= LOGIN ================= */

async function login(){

const email = document.getElementById("email").value;
const password = document.getElementById("password").value;

try{

const res = await fetch(`${API}/login`,{
method:"POST",
headers:{
"Content-Type":"application/json"
},
body:JSON.stringify({
email,
password
})
});

const data = await res.json();

if(data.token){

localStorage.setItem("token",data.token);
localStorage.setItem("user",JSON.stringify(data.user));

alert("Login successful");

window.location.href="index.html";

}else{

alert(data.message || "Login failed");

}

}catch(err){

console.error("Login error:", err);
alert("Server error");

}

}

document.getElementById("loginBtn")?.addEventListener("click", login);
document.getElementById("signupBtn")?.addEventListener("click", signup);
