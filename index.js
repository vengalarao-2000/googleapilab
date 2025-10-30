const vision = require('@google-cloud/vision');
const fs = require('fs');
const PImage = require('pureimage');
require('dotenv').config();
// If the var is set, pass it explicitly; otherwise rely on ADC (e.g., on GCP)
const keyFile = process.env.GOOGLE_APPLICATION_CREDENTIALS;
const client = new vision.ImageAnnotatorClient(
    keyFile ? { keyFilename: keyFile } : {}
);

// Optional: friendly warning in local dev
if (process.env.NODE_ENV !== 'production' && keyFile && !fs.existsSync(keyFile)) {
    console.warn(
        `Warning: GOOGLE_APPLICATION_CREDENTIALS points to a missing file: ${keyFile}`
    );
}


// 1) Detect pets (dogs/cats) using Object Localization
async function detectPets(inputFile) {
    const request = { image: { source: { filename: inputFile } } };
    const [result] = await client.objectLocalization(request);
    const objects = result.localizedObjectAnnotations || [];
    const WANT = new Set(['dog', 'cat', 'person']);
    const pets = objects.filter(o => WANT.has(o.name.toLowerCase()));
    console.log(`Found ${pets.length} pet object(s):`, pets.map(p => p.name).join(', ') || 'none');
    return pets;
}

// 2) Draw boxes (note: objectLocalization uses *normalized* [0..1] coords)
async function highlightObjects(inputFile, objects, outputFile) {
    const stream = fs.createReadStream(inputFile);
    let img;
    if (/\.jpe?g$/i.test(inputFile)) img = await PImage.decodeJPEGFromStream(stream);
    else if (/\.png$/i.test(inputFile)) img = await PImage.decodePNGFromStream(stream);
    else throw new Error(`Unsupported extension: ${inputFile}`);

    const ctx = img.getContext('2d');
    ctx.drawImage(img, 0, 0);
    ctx.strokeStyle = 'rgba(0,255,0,0.85)';
    ctx.lineWidth = 5;

    objects.forEach(obj => {
        const verts = obj.boundingPoly.normalizedVertices; // [{x,y} in 0..1]
        if (!verts || verts.length === 0) return;

        ctx.beginPath();
        verts.forEach((v, i) => {
            const x = (v.x || 0) * img.width;
            const y = (v.y || 0) * img.height;
            if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        });
        // close polygon
        const x0 = (verts[0].x || 0) * img.width;
        const y0 = (verts[0].y || 0) * img.height;
        ctx.lineTo(x0, y0);
        ctx.stroke();
    });

    console.log(`Writing to ${outputFile}`);
    const out = fs.createWriteStream(outputFile);
    await PImage.encodePNGToStream(img, out);
}

// 3) Main: detect pets instead of human faces
async function main(inputFile, outputFile = 'out.png') {
    const pets = await detectPets(inputFile);
    await highlightObjects(inputFile, pets, outputFile);
    console.log('Finished!');
}

if (require.main === module) {
    const [input = 'resources/img_02.jpg', output = 'out.png'] = process.argv.slice(2);
    main(input, output).catch(err => { console.error(err); process.exit(1); });
}
