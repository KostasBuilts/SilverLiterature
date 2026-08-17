# Reaching the app from another machine, and turning on HTTPS

## First: you probably did not have a certificate problem

If the page loaded from the host browser but the styling and buttons were
missing, that was **not** a certificate problem. There was no HTTPS involved at
all, so there was nothing for the browser to distrust.

The cause was a security header. Helmet, the library that sets those headers,
includes `upgrade-insecure-requests` in its defaults. That directive tells the
browser: *fetch every stylesheet, script and image over HTTPS, even though this
page arrived over HTTP.* The server only spoke HTTP, so each of those requests
failed — leaving bare HTML.

It worked in the VM's own browser because `localhost` is treated as trustworthy
and exempt from the upgrade. From the host, the app was reached by IP address,
which is not exempt.

That is fixed in `src/app.js`: the directive is now only sent when a certificate
is actually configured. **Restart the app and it will work over plain HTTP from
the host.**

Two related traps, also handled:

- `Strict-Transport-Security` is no longer sent over HTTP. A browser that
  receives it remembers to refuse plain HTTP for that address, sometimes long
  after you have moved on, and clearing it is fiddly.
- The session cookie is only marked `Secure` when HTTPS is on. Marking it
  otherwise means the browser withholds it and nobody can sign in.

## If you still want HTTPS

Worth doing eventually — passwords currently cross the network in the clear, and
on a real deployment that matters. For a VM you are developing on, it is
optional.

### The easy way: mkcert

`mkcert` creates a small certificate authority, trusts it on your machine, and
issues certificates from it. It is the least painful option because **Firefox
keeps its own list of trusted authorities separate from the operating system**,
and mkcert knows how to install into it.

On the **host** machine:

```bash
# macOS
brew install mkcert nss        # nss is what lets it reach Firefox's own store

# Debian/Ubuntu
sudo apt install libnss3-tools
# then install mkcert from https://github.com/FiloSottile/mkcert/releases

mkcert -install
```

Then create a certificate for the VM, naming every address you use to reach it:

```bash
mkcert 192.168.1.50 silverliterature.local localhost
```

That writes two files. Copy them to the VM, put them somewhere outside the
repository, and point the app at them in `.env`:

```
SSL_KEY_FILE=/etc/silverliterature/key.pem
SSL_CERT_FILE=/etc/silverliterature/cert.pem
```

Restart, and it serves `https://192.168.1.50:3000` with no warning — because the
authority that signed it is one your host now trusts.

If you ran `mkcert -install` on the **VM** rather than the host, the host's
Firefox will not know that authority. Copy the root certificate across
(`mkcert -CAROOT` prints where it lives) and import it, as below.

### The manual way: openssl

If you cannot install mkcert:

```bash
openssl req -x509 -nodes -days 825 -newkey rsa:2048 \
  -keyout key.pem -out cert.pem \
  -subj "/CN=192.168.1.50" \
  -addext "subjectAltName=IP:192.168.1.50,DNS:localhost"
```

The `subjectAltName` line matters. Modern browsers ignore the old `CN` field
entirely and will reject a certificate that does not list the exact address you
typed.

Then point `.env` at the two files as above.

This certificate is self-signed, so Firefox will warn. To stop the warning:

1. Open the site and accept the warning once — or, to trust it properly:
2. Firefox → Settings → Privacy & Security → Certificates → **View
   Certificates** → **Authorities** → **Import** → choose `cert.pem` → tick
   *Trust this CA to identify websites*.

Note the separate store: **adding the certificate to Windows or macOS will not
affect Firefox.** That is the single most common reason "I already installed it"
does not work. (Firefox can be told to read the OS store by setting
`security.enterprise_roots.enabled` to true in `about:config`, but importing
directly is more predictable.)

Chrome and Edge do use the OS store, which is why they often behave differently
from Firefox on the same machine.

### Checking it worked

```bash
npm start
```

It prints which scheme it is using. If HTTPS is on and the page still will not
load, check in this order:

- Is the VM's firewall allowing the port? `sudo ufw allow 3000`
- Does the certificate list the exact address you typed — IP and hostname are
  different as far as the certificate is concerned.
- Is the VM's network in bridged or host-only mode, so the host can reach it at
  all?

## Reaching the VM in the first place

The app listens on all interfaces, not only `localhost`, so it is reachable from
outside once the network allows it. If the host cannot connect at all:

- **Bridged** networking gives the VM its own address on your network. Find it
  with `ip addr`.
- **NAT** networking needs a port forwarded from host to guest in the VM
  settings before anything can reach it.
