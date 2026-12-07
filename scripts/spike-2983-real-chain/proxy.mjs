// localhost:8301 in the container -> the Live Host on the Mac, so every client
// addresses it as localhost (the host's LIVE_AUTH=none host check, no plain-http warning).
import net from "node:net";

const target = { host: "host.docker.internal", port: 8301 };
net.createServer((client) => {
    const upstream = net.connect(target);
    client.setNoDelay(true);
    upstream.setNoDelay(true);
    client.pipe(upstream);
    upstream.pipe(client);
    const close = () => {
        client.destroy();
        upstream.destroy();
    };
    client.on("error", close);
    upstream.on("error", close);
}).listen(8301, "127.0.0.1", () => console.log("proxy on 127.0.0.1:8301"));
