const express = require("express");
const http = require("http");
// const { connected } = require("process");
// import { preOfferAnswer } from "./public/js/constants";
// // import * as constants from "./public/js/constants";

const PORT = process.env.PORT || 3000;

const app = express();
const server = http.createServer(app);
const io = require("socket.io")(server);

app.use(express.static("public"));

app.get('/', (req, res) => {
    res.sendFile(__dirname + "/public/index.html");
});

let connectedPeers = [];

io.on('connection', (socket) => {
  connectedPeers.push(socket.id);
    
    socket.on('pre-offer', (data) => {
        console.log("pre-offer-came");
        const { calleePersonalCode, callType } = data;  
        console.log(calleePersonalCode);
        console.log(connectedPeers);
        const connectedPeer = connectedPeers.find( 
            (peerSocketId) => peerSocketId === calleePersonalCode
        ); 

        console.log(connectedPeer);

        if (connectedPeer) {
            const data = {
                callerSocketId: socket.id,
                callType,
            }; 

            io.to(calleePersonalCode).emit("pre-offer",data);
        }else {
            const data = {
                preOfferAnswer: "CALLEE_NOT_FOUND",
            };
            io.to(socket.id).emit('pre-offer-answer', data);
        }
    });

    socket.on("pre-offer-answer", (data) => {
        
        const connectedPeer = connectedPeers.find( 
            (peerSocketId) => peerSocketId === data.callerSocketId
        ); 

        if (connectedPeer) {
            io.to(data.callerSocketId).emit('pre-offer-answer', data);
        };

    });

    socket.on("webRTC-Signaling", (data) => {
        const { connectedUserSocketId } = data;

        const connectedPeer = connectedPeers.find( 
            (peerSocketId) => peerSocketId === connectedUserSocketId
        ); 

        if (connectedPeer) {
            io.to(connectedUserSocketId).emit("webRTC-Signaling", data);
        }
    });

    socket.on('user-hanged-up', (data) => {
        const { connectedUserSocketId } = data;
        console.log('User hanged up, notifying:', connectedUserSocketId);

        const connectedPeer = connectedPeers.find(
            (peerSocketId) => peerSocketId === connectedUserSocketId
        );

        if (connectedPeer) {
            io.to(connectedUserSocketId).emit('user-hanged-up');
        }
    });

    socket.on("disconnect", () => {
        console.log("user disconnected");

        const newConnectedPeers = connectedPeers.filter((peerSocketId) => {
            return peerSocketId !== socket.id;
        });

        connectedPeers = newConnectedPeers; 
        console.log(connectedPeers);
    });
});

server.listen(PORT, () => {
    console.log(`Listening on port ${PORT}`);
});