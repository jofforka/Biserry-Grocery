// Home is a service directory. Product search only navigates to Shop; it never
// fetches catalogue records, handles payment or shares private customer data.
import {sectionFromUrl} from "./catalogue-sections.js";
const query=new URLSearchParams(location.search);
const source=document.getElementById("homeSearchSource"),search=document.getElementById("homeSearchInput");
if(source)source.value=sectionFromUrl(query);
if(search&&query.has("q"))search.value=query.get("q").slice(0,120);
