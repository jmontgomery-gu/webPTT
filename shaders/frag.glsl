#version 300 es

precision highp float;

in highp vec2 vTextureCoord;
in vec2 LongLat;

uniform sampler2D uSampler;
uniform sampler2D uColorSampler; //jm
uniform float texScale;
uniform float dataUnits;
uniform vec2 longLatRange;
uniform float latitudeDirection;
uniform vec2 heightRange;
uniform float reliefScale;
uniform bool useZoomCompensation;
uniform vec3 lightDir;
uniform vec3 monoColor;
uniform float useMono;
uniform float mPerDegAtEq;

out vec4 fragColor;

void main(void) 
{
    vec2 height0, height1;
    float height;
    vec4 color;

    vec2 tex = vTextureCoord; 
    // Keep the historical color mapping in raw sample units.
    height = texture(uSampler, tex).r / texScale;
    height = (height - heightRange[0]) / (heightRange[1] - heightRange[0]);   // Convert to a [0 --> 1] value for the color lookup.  
    vec4 colorFalse = texture(uColorSampler, vec2(height, 0.0));
    vec4 colorMono = vec4((height + .35) * monoColor + vec3(.2, .2, .2), 1.0);  // .35 is an ambient "minimum" amount of light, and the .2 gray brightens everything up uniformly
    color = mix(colorFalse, colorMono, useMono);

    vec2 texelSize = 1.0 / vec2(textureSize(uSampler, 0));
    vec2 texDx = dFdx(vTextureCoord);
    vec2 texDy = dFdy(vTextureCoord);
    vec2 sampleStep = max(texelSize, abs(texDx) + abs(texDy));
    vec2 minCoord = 0.5 * texelSize;
    vec2 maxCoord = 1.0 - minCoord;
    tex = clamp(vTextureCoord, minCoord, maxCoord);
    vec2 coordX0 = clamp(tex - vec2(sampleStep.x, 0.0), minCoord, maxCoord);
    vec2 coordX1 = clamp(tex + vec2(sampleStep.x, 0.0), minCoord, maxCoord);
    vec2 coordY0 = clamp(tex - vec2(0.0, sampleStep.y), minCoord, maxCoord);
    vec2 coordY1 = clamp(tex + vec2(0.0, sampleStep.y), minCoord, maxCoord);
    height0.x = textureGrad(uSampler, coordX0, texDx, texDy).r / texScale;
    height1.x = textureGrad(uSampler, coordX1, texDx, texDy).r / texScale;
    height0.y = textureGrad(uSampler, coordY0, texDx, texDy).r / texScale;
    height1.y = textureGrad(uSampler, coordY1, texDx, texDy).r / texScale;
    
    float latitudeCos = cos(LongLat.y);
    vec2 MetersOverFragment = vec2(coordX1.x - coordX0.x, coordY1.y - coordY0.y) * longLatRange * mPerDegAtEq * vec2(latitudeCos, 1.0);
    vec2 HeightDiffInMeters = (height1 - height0) * dataUnits;
    vec2 slope = vec2(0.0);
    if (latitudeCos > 0.00001 && MetersOverFragment.x > 0.000001)
        slope.x = HeightDiffInMeters.x / MetersOverFragment.x;
    if (MetersOverFragment.y > 0.000001)
        slope.y = latitudeDirection * HeightDiffInMeters.y / MetersOverFragment.y;
    slope *= 4.0 * reliefScale;
    if (useZoomCompensation) {
        vec2 groundDx = dFdx(LongLat) * vec2(latitudeCos, 1.0);
        vec2 groundDy = dFdy(LongLat) * vec2(latitudeCos, 1.0);
        float metersPerPixel = sqrt(length(groundDx) * length(groundDy)) * mPerDegAtEq * (180.0 / 3.14159265);
        slope *= clamp(pow(metersPerPixel / 400.0, 0.25), 0.75, 1.5);
    }
    vec3 bumpNormal = normalize(vec3(slope, 1.0));
    float intensity = min(max(dot(bumpNormal, lightDir), 0.0), 1.0) + .3;  // .3 is an "ambient"

    fragColor = vec4(intensity * color.rgb, 1.0);      
}