#version 300 es

in vec3 aVertexPosition;
in vec2 aVertexTextureCoords;

uniform sampler2D uSampler;
uniform mat4 uMVMatrix;
uniform mat4 uPMatrix;

uniform float heightScale;
uniform float dataUnits;
uniform vec2 longLatRange;
uniform vec2 heightRange;
uniform float reliefScale;
uniform vec3 lightDir;
uniform vec3 monoColor;
uniform float useMono;
uniform float mPerDegAtEq;
uniform int projectionMode;     // 0 = plain lon/lat, 1 = uniform cos(center lat) squeeze, 2 = sinusoidal
uniform vec2 projCenter;        // Center longitude/latitude of the patch, in degrees

out vec2 vTextureCoord;
out vec2 LongLat;

void main(void) 
{
        vec3 pos = aVertexPosition;
        LongLat = aVertexPosition.xy * 3.14159 / 180.0;   // Converting to radians for map projection slope adjustment

        // Squeeze longitude toward the patch's center meridian, either by one factor or per row.
        float xScale = 1.0;
        if (projectionMode == 1)
                xScale = cos(radians(projCenter.y));
        else if (projectionMode == 2)
                xScale = cos(LongLat.y);
        if (projectionMode != 0)
                pos.x = projCenter.x + (pos.x - projCenter.x) * xScale;

        // Turn height sampling off if not used (optimizer should work since heightScale is uniform)
        // Note that the x,y coordinates are in degrees, so we have to account for that when setting the height.
        // With plain lon/lat, x is stretched by 1/cos(lat), so the height is stretched to match.  With a
        // squeezed x, both axes are in true ground scale, so no latitude factor is needed.
        if (heightScale > .001)                 
                pos.z = texture(uSampler, aVertexTextureCoords).r * dataUnits * heightScale / (mPerDegAtEq * (projectionMode == 0 ? cos(LongLat.y) : 1.0));

        vTextureCoord = aVertexTextureCoords;
        gl_Position = uPMatrix * uMVMatrix * vec4(pos, 1.0);
}
