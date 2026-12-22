/* DupeXam generated worker bundle — built by scripts/build-workers.mjs from the typed source. Edit the .ts entry, never this file. */
var x={MaxFiles:256,MaxBytes:16777216,FlushDelayMs:12};function A(e,t,a,s){let r=new TextEncoder().encode(`${e}:`),i=new Uint8Array(r.length+t.length+a.length+s.length);return i.set(r,0),i.set(t,r.length),i.set(a,r.length+t.length),i.set(s,r.length+t.length+a.length),i}var S=`
struct FileDesc {
  offset: u32,
  length: u32,
};

@group(0) @binding(0) var<storage, read> data: array<u32>;
@group(0) @binding(1) var<storage, read> descs: array<FileDesc>;
@group(0) @binding(2) var<storage, read_write> digests: array<u32>;

const K: array<u32, 64> = array<u32, 64>(
  0x428a2f98u, 0x71374491u, 0xb5c0fbcfu, 0xe9b5dba5u, 0x3956c25bu, 0x59f111f1u, 0x923f82a4u, 0xab1c5ed5u,
  0xd807aa98u, 0x12835b01u, 0x243185beu, 0x550c7dc3u, 0x72be5d74u, 0x80deb1feu, 0x9bdc06a7u, 0xc19bf174u,
  0xe49b69c1u, 0xefbe4786u, 0x0fc19dc6u, 0x240ca1ccu, 0x2de92c6fu, 0x4a7484aau, 0x5cb0a9dcu, 0x76f988dau,
  0x983e5152u, 0xa831c66du, 0xb00327c8u, 0xbf597fc7u, 0xc6e00bf3u, 0xd5a79147u, 0x06ca6351u, 0x14292967u,
  0x27b70a85u, 0x2e1b2138u, 0x4d2c6dfcu, 0x53380d13u, 0x650a7354u, 0x766a0abbu, 0x81c2c92eu, 0x92722c85u,
  0xa2bfe8a1u, 0xa81a664bu, 0xc24b8b70u, 0xc76c51a3u, 0xd192e819u, 0xd6990624u, 0xf40e3585u, 0x106aa070u,
  0x19a4c116u, 0x1e376c08u, 0x2748774cu, 0x34b0bcb5u, 0x391c0cb3u, 0x4ed8aa4au, 0x5b9cca4fu, 0x682e6ff3u,
  0x748f82eeu, 0x78a5636fu, 0x84c87814u, 0x8cc70208u, 0x90befffau, 0xa4506cebu, 0xbef9a3f7u, 0xc67178f2u
);

var<private> W: array<u32, 64>;
var<private> state: array<u32, 8>;

fn readByte(abs: u32) -> u32 {
  let word = data[abs >> 2u];
  return (word >> ((abs & 3u) * 8u)) & 0xFFu;
}

fn readWordBe(abs: u32) -> u32 {
  return (readByte(abs) << 24u) | (readByte(abs + 1u) << 16u) | (readByte(abs + 2u) << 8u) | readByte(abs + 3u);
}

fn rotr(x: u32, n: u32) -> u32 {
  return (x >> n) | (x << (32u - n));
}

fn compress() {
  for (var t = 16u; t < 64u; t = t + 1u) {
    let w15 = W[t - 15u];
    let w2 = W[t - 2u];
    let s0 = rotr(w15, 7u) ^ rotr(w15, 18u) ^ (w15 >> 3u);
    let s1 = rotr(w2, 17u) ^ rotr(w2, 19u) ^ (w2 >> 10u);
    W[t] = W[t - 16u] + s0 + W[t - 7u] + s1;
  }
  var a = state[0]; var b = state[1]; var c = state[2]; var d = state[3];
  var e = state[4]; var f = state[5]; var g = state[6]; var h = state[7];
  for (var t = 0u; t < 64u; t = t + 1u) {
    let S1 = rotr(e, 6u) ^ rotr(e, 11u) ^ rotr(e, 25u);
    let ch = (e & f) ^ (~e & g);
    let temp1 = h + S1 + ch + K[t] + W[t];
    let S0 = rotr(a, 2u) ^ rotr(a, 13u) ^ rotr(a, 22u);
    let maj = (a & b) ^ (a & c) ^ (b & c);
    let temp2 = S0 + maj;
    h = g; g = f; f = e; e = d + temp1; d = c; c = b; b = a; a = temp1 + temp2;
  }
  state[0] = state[0] + a; state[1] = state[1] + b;
  state[2] = state[2] + c; state[3] = state[3] + d;
  state[4] = state[4] + e; state[5] = state[5] + f;
  state[6] = state[6] + g; state[7] = state[7] + h;
}

@compute @workgroup_size(1)
fn main(@builtin(workgroup_id) wg: vec3<u32>) {
  let fileIdx = wg.x;
  if (fileIdx >= arrayLength(&descs)) {
    return;
  }
  let desc = descs[fileIdx];
  state[0] = 0x6a09e667u; state[1] = 0xbb67ae85u; state[2] = 0x3c6ef372u; state[3] = 0xa54ff53au;
  state[4] = 0x510e527fu; state[5] = 0x9b05688cu; state[6] = 0x1f83d9abu; state[7] = 0x5be0cd19u;
  let length = desc.length;
  // The complete interior blocks (everything but the trailing partial block).
  let fullBlocks = length / 64u;
  for (var block = 0u; block < fullBlocks; block = block + 1u) {
    let base = desc.offset + block * 64u;
    for (var t = 0u; t < 16u; t = t + 1u) {
      W[t] = readWordBe(base + t * 4u);
    }
    compress();
  }
  // The padded tail: the partial block (0-63 bytes) + 0x80 + zero fill + the 64-bit bit length.
  let tailLen = length - fullBlocks * 64u;
  let tailOffset = desc.offset + fullBlocks * 64u;
  let tailBlocks = select(2u, 1u, tailLen < 56u);
  for (var block = 0u; block < tailBlocks; block = block + 1u) {
    for (var t = 0u; t < 16u; t = t + 1u) {
      let byteIdx = t * 4u;
      var word = 0u;
      for (var b = 0u; b < 4u; b = b + 1u) {
        let inTail = block * 64u + byteIdx + b;
        var byte = 0u;
        if (inTail < tailLen) {
          byte = readByte(tailOffset + inTail);
        } else if (inTail == tailLen) {
          byte = 0x80u;
        }
        word = word | (byte << (24u - b * 8u));
      }
      W[t] = word;
    }
    // The bit length rides the FINAL padded block's last two words (big-endian 64-bit).
    if (block == tailBlocks - 1u) {
      W[14] = length / 0x20000000u;
      W[15] = (length % 0x20000000u) * 8u;
    }
    compress();
  }
  // The digest words land big-endian-ordered in the output (the hex conversion on the CPU side reads each word's bytes in order).
  let outBase = fileIdx * 8u;
  digests[outBase + 0u] = state[0];
  digests[outBase + 1u] = state[1];
  digests[outBase + 2u] = state[2];
  digests[outBase + 3u] = state[3];
  digests[outBase + 4u] = state[4];
  digests[outBase + 5u] = state[5];
  digests[outBase + 6u] = state[6];
  digests[outBase + 7u] = state[7];
}
`;var P={name:"dupexam",version:"0.3.0",private:!0,description:"DupeXam \u2014 the local-first duplicate file workbench: multi-stage checksum verification, matching scores, selection strategies, recovery files, and audit logging \u2014 restyled as an IDE.",author:"Hossam Magdy Balaha <h3ossam@gmail.com> (https://hossambalaha.github.io/)",license:"MIT",homepage:"https://hossambalaha.github.io/DupeXam/",repository:{type:"git",url:"https://github.com/HossamBalaha/DupeXam.git"},keywords:["duplicate-files","deduplication","sha256","file-system-access-api","local-first","ide","web-application"],packageManager:"bun@1.3.14",funding:{type:"buymeacoffee",url:"https://www.buymeacoffee.com/hossammbalaha"},engines:{node:">=20.9"},scripts:{dev:"node scripts/dev.mjs",build:"node scripts/build-workers.mjs && next build && node scripts/copy-standalone.mjs","build:workers":"node scripts/build-workers.mjs",start:"node scripts/server.mjs",lint:"eslint .",typecheck:"tsc --noEmit",test:"vitest run",check:"bun run lint && bun run typecheck && bun run test && node scripts/check-changelog.mjs","check:changelog":"node scripts/check-changelog.mjs",zip:"python3 scripts/BuildZip.py",desktop:"node scripts/desktop.mjs","desktop:native":"node scripts/desktop.mjs --native","desktop:build":"bun run build && bun scripts/dereference-standalone.js && bun scripts/clean-dist-desktop.mjs && bunx electron-builder --win --publish never","gen:favicons":"python scripts/gen-favicons.py || python3 scripts/gen-favicons.py","desktop:build:all":"bun run build && bun scripts/dereference-standalone.js && bun scripts/clean-dist-desktop.mjs && bunx electron-builder --publish never","desktop:build:win":"bun run build && bun scripts/dereference-standalone.js && bun scripts/clean-dist-desktop.mjs && bunx electron-builder --win --publish never","desktop:build:mac":"bun run build && bun scripts/dereference-standalone.js && bun scripts/clean-dist-desktop.mjs && bunx electron-builder --mac --publish never","desktop:build:linux":"bun run build && bun scripts/dereference-standalone.js && bun scripts/clean-dist-desktop.mjs && bunx electron-builder --linux --publish never",icons:"python scripts/gen-favicons.py || python3 scripts/gen-favicons.py",doctor:"python3 scripts/doctor.py",preflight:"bash scripts/release-check.sh","verify-zip":"python3 scripts/verify-zip.py"},dependencies:{"@radix-ui/react-context-menu":"^2.3.1","@radix-ui/react-dialog":"^1.1.14","@radix-ui/react-dropdown-menu":"^2.1.6","@radix-ui/react-label":"^2.1.20","@radix-ui/react-menubar":"^1.2.1","@radix-ui/react-select":"^2.4.4","@radix-ui/react-slot":"^1.5.3","@radix-ui/react-switch":"^1.2.5","@radix-ui/react-tabs":"^1.1.12","@radix-ui/react-tooltip":"^1.4.4","class-variance-authority":"^0.7.1",clsx:"^2.1.1","electron-updater":"^6.6.2","hash-wasm":"^4.12.0","js-sha256":"^0.11.0",katex:"^0.16.22","lucide-react":"^0.525.0",next:"^16.1.1",react:"^19.0.0","react-dom":"^19.0.0","tailwind-merge":"^3.3.1"},devDependencies:{esbuild:"^0.28.2","@eslint/eslintrc":"^3.3.1","@eslint/js":"^10.0.1","@tailwindcss/postcss":"^4","@types/node":"^24","@types/react":"^19","@types/react-dom":"^19",eslint:"^10","eslint-config-next":"^16.5.1",prettier:"^3.4.2",tailwindcss:"^4","tw-animate-css":"^1.3.5",typescript:"^5",vitest:"^3.2.4",electron:"^45.5.0","electron-builder":"^26.18.0"},main:"electron-main.js",desktopName:"com.dupexam.desktop",build:{appId:"com.dupexam.desktop",productName:"DupeXam",asar:!0,asarUnpack:".next/standalone/**/*",protocols:[{name:"DupeXam",schemes:["dupexam"],role:"Viewer"}],directories:{output:"dist-desktop"},win:{target:[{target:"portable",arch:["x64"]},{target:"nsis",arch:["x64"]}],icon:"public/icon.ico"},portable:{artifactName:"${productName}-${version}-win-${arch}-Portable.${ext}"},nsis:{artifactName:"${productName}-${version}-win-${arch}-Setup.${ext}",oneClick:!1,perMachine:!1,allowToChangeInstallationDirectory:!0,allowElevation:!0,deleteAppDataOnUninstall:!1,createDesktopShortcut:!0,createStartMenuShortcut:!0,shortcutName:"DupeXam",differentialPackage:!0,runAfterFinish:!0,include:"build/installer.nsh"},mac:{target:[{target:"zip",arch:["arm64","x64"]},{target:"dmg",arch:["arm64","x64"]}],artifactName:"${productName}-${version}-mac-${arch}-Portable.${ext}",icon:"public/android-chrome-512x512.png",identity:"-"},dmg:{artifactName:"${productName}-${version}-mac-${arch}-Setup.${ext}"},linux:{target:[{target:"AppImage",arch:["x64"]},{target:"deb",arch:["x64"]}],icon:"public/android-chrome-512x512.png",category:"Utility"},appImage:{artifactName:"${productName}-${version}-linux-${arch}-Portable.${ext}"},deb:{artifactName:"${productName}-${version}-linux-${arch}-Setup.${ext}",afterInstall:"build/postinst-deb.sh"},files:["electron-main.js","preload.js",".next/standalone/**/*","public/**/*"],npmRebuild:!1,publish:{provider:"github",owner:"HossamBalaha",repo:"DupeXam"}}};var K=P.version;var U=64*1024,j=32*1024*1024,G=8*1024*1024,M=1024*1024;var F={QuickWindow:U,FullChunk:G,VerifyChunk:M};var q=new Uint32Array(64);function H(e){let t=F.QuickWindow,a=e.slice(0,t),s=e.size>t?e.slice(Math.max(0,e.size-t)):null,r=e.size>t*3?e.slice(Math.floor(e.size/2)-Math.floor(t/2),Math.floor(e.size/2)+Math.ceil(t/2)):null;return{Head:a,Middle:r,Tail:s}}var p={MAP_READ:1,MAP_WRITE:2,COPY_SRC:4,COPY_DST:8,STORAGE:128},n=null,m=null,g=null,T="",y=[],v=0,b=null;async function D(e){if(!e.File)return null;let t=H(e.File),[a,s,r]=await Promise.all([t.Head.arrayBuffer(),t.Middle?t.Middle.arrayBuffer():Promise.resolve(new ArrayBuffer(0)),t.Tail?t.Tail.arrayBuffer():Promise.resolve(new ArrayBuffer(0))]),i=new Uint8Array(a),d=new Uint8Array(s),o=new Uint8Array(r);return A(e.File.size,i,d,o)}async function R(){b&&(clearTimeout(b),b=null);let e=y.splice(0,y.length);if(v=0,!e.length||!n||!m||!g){e.forEach(r=>{let i={Id:r.Id,Ok:!1,Result:"the GPU lane lost its device"};self.postMessage(i)});return}e.forEach(r=>{let i={Kind:"Start",Id:r.Id};self.postMessage(i)});let t=null,a=null,s=null;try{let r=e.reduce((u,c)=>u+c.Bytes.length,0),i=new Uint8Array(Math.ceil(r/4)*4+4*e.length),d=0;e.forEach(u=>{let c=Math.ceil(d/4)*4;i.set(u.Bytes,c),u.Offset=c,d=c+u.Bytes.length});let o=new Uint32Array(e.length*2);e.forEach((u,c)=>{o[c*2]=u.Offset,o[c*2+1]=u.Bytes.length}),t=n.createBuffer({size:i.byteLength,usage:p.STORAGE|p.COPY_DST}),a=n.createBuffer({size:o.byteLength,usage:p.STORAGE|p.COPY_DST}),s=n.createBuffer({size:e.length*32,usage:p.STORAGE|p.COPY_SRC|p.MAP_READ}),n.queue.writeBuffer(t,0,i),n.queue.writeBuffer(a,0,o);let w=n.createBindGroup({layout:g,entries:[{binding:0,resource:{buffer:t}},{binding:1,resource:{buffer:a}},{binding:2,resource:{buffer:s}}]}),h=n.createCommandEncoder(),f=h.beginComputePass();f.setPipeline(m),f.setBindGroup(0,w),f.dispatchWorkgroups(e.length),f.end(),n.queue.submit([h.finish()]),await n.queue.onSubmittedWorkDone(),await s.mapAsync(p.MAP_READ);let I=new Uint32Array(s.getMappedRange().slice(0));s.unmap(),t.destroy(),a.destroy(),s.destroy(),e.forEach((u,c)=>{let B="";for(let k=0;k<8;k+=1)B+=(I[c*8+k]>>>0).toString(16).padStart(8,"0");let _={Id:u.Id,Ok:!0,Result:B};self.postMessage(_)})}catch(r){try{t&&t.destroy(),a&&a.destroy(),s&&s.destroy()}catch{}let i=String(r?.message??r);e.forEach(d=>{let o={Id:d.Id,Ok:!1,Result:`the GPU batch failed: ${i}`};self.postMessage(o)})}}var L=Promise.resolve(),O=12e3,E=!1,l=null;async function W(){let e=!1,t=new Promise((a,s)=>{setTimeout(()=>{e=!0,s(new Error("the WebGPU boot exceeded its 12-second overall budget (adapter + device + pipeline compile) \u2014 the lane retires and the CPU lanes carry the scan"))},O)});try{let a=navigator.gpu;if(!a){l={Kind:"GpuReady",Ok:!1,Label:"this browser or desktop shell exposes no navigator.gpu \u2014 WebGPU is not available"},self.postMessage(l);return}let s=async(w,h)=>{if(e)throw new Error("the overall boot budget was already spent");return w.catch(f=>{throw f instanceof Error?f:new Error(`${h}: ${String(f)}`)})},r=await s(Promise.race([a.requestAdapter({powerPreference:"high-performance"}),t]),"requestAdapter");if(!r){l={Kind:"GpuReady",Ok:!1,Label:"requestAdapter returned no adapter (the shell may have hardware acceleration disabled, or the drivers refused the WebGPU backend)"},self.postMessage(l);return}let i=await s(Promise.race([r.requestDevice(),t]),"requestDevice"),d=i.createShaderModule({code:S}),o=i.createComputePipeline({layout:"auto",compute:{module:d,entryPoint:"main"}});g=o.getBindGroupLayout(0),n=i,m=o,T=r.info?.description||r.info?.vendor||"WebGPU adapter",l={Kind:"GpuReady",Ok:!0,Label:T},self.postMessage(l)}catch(a){l={Kind:"GpuReady",Ok:!1,Label:`the WebGPU probe failed: ${String(a?.message??a)}`},self.postMessage(l)}finally{E=!0}}W();self.onmessage=e=>{let t=e.data;if(t&&t.Kind==="GpuProbe"){E&&l&&self.postMessage(l);return}if(t&&t.Kind==="GpuShutdown"){if(n){try{n.destroy()}catch{}n=null,m=null,g=null}return}let a=e.data;if(a.Mode!=="Quick"||(a.Algo??"sha256")!=="sha256"){let s={Id:a.Id,Ok:!1,Result:"the GPU lane only serves SHA-256 quick jobs"};self.postMessage(s);return}L=L.then(async()=>{try{let s=await D(a);if(!s){let r={Id:a.Id,Ok:!1,Result:"the GPU lane could not read the file"};self.postMessage(r);return}y.push({Id:a.Id,Bytes:s,Offset:0}),v+=s.length,y.length>=x.MaxFiles||v>=x.MaxBytes?await R():b||(b=setTimeout(()=>{R()},x.FlushDelayMs))}catch(s){let r={Id:a.Id,Ok:!1,Result:String(s?.message??s)};self.postMessage(r)}})};
